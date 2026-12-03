import "server-only";

import { unstable_cache } from "next/cache";
import mongoose, { type ClientSession } from "mongoose";
import { connectToDatabase } from "@/lib/db/mongoose";
import { toPlain } from "@/lib/db/plain";
import { CACHE_TAGS } from "@/lib/cache-tags";
import { AccountModel } from "@/models/account";
import { TransactionModel } from "@/models/transaction";
import { toMinorUnits } from "@/lib/money";
import { runInTransaction } from "@/lib/db/transaction";
import {
  resolveAccountCurrency,
  summarizeBalances,
  type CurrencyBalanceRow,
} from "@/lib/currency";
import type { SupportedCurrency } from "@/models/workspace";
import { TransferModel } from "@/models/transfer";
import { computeAccountBalanceMinor } from "@/features/accounts/balance-math";
import type { CreateAccountInput } from "@/features/accounts/schemas";
import { getWorkspaceExchangeContext } from "@/features/workspaces/exchange-context";
import {
  findWorkspaceIdempotentId,
  registerWorkspaceIdempotentResource,
} from "@/lib/idempotency/workspace-resource";

export class AccountsRepository {
  async findByIdempotencyKey(workspaceId: string, idempotencyKey: string) {
    await connectToDatabase();
    const existingId = await findWorkspaceIdempotentId(workspaceId, idempotencyKey);
    if (!existingId) return null;
    return AccountModel.findOne({ _id: existingId, workspaceId }).lean();
  }

  /**
   * Creates an account. `openingBalance` arrives as a decimal (e.g. 500.75)
   * and is converted to minor units here — this is the boundary where user
   * input becomes the app's internal money representation.
   *
   * `cachedBalance` starts equal to `openingBalance`: with zero transactions
   * recorded yet, the two numbers are the same by definition.
   */
  async create(input: CreateAccountInput, workspaceCurrency: SupportedCurrency) {
    await connectToDatabase();

    const openingBalanceMinor = toMinorUnits(input.openingBalance);
    const currency = resolveAccountCurrency(input.currency, workspaceCurrency);

    const account = await AccountModel.create({
      workspaceId: input.workspaceId,
      name: input.name,
      type: input.type,
      currency,
      openingBalance: openingBalanceMinor,
      cachedBalance: openingBalanceMinor,
    });

    await registerWorkspaceIdempotentResource(
      input.workspaceId,
      input.idempotencyKey,
      "account",
      account._id.toString(),
    );

    return account.toObject();
  }

  listForWorkspace = unstable_cache(
    async (workspaceId: string) => {
      await connectToDatabase();

      const docs = await AccountModel.find({ workspaceId, isArchived: false })
        .sort({ createdAt: 1 })
        .lean();
      return docs.map((doc) => toPlain(doc));
    },
    ["accounts-for-workspace"],
    { revalidate: 30, tags: [CACHE_TAGS.accounts] },
  );

  async getWorkspaceBalanceSummary(workspaceId: string) {
    await connectToDatabase();

    const [{ baseCurrency, exchangeRates }, rows] = await Promise.all([
      getWorkspaceExchangeContext(workspaceId),
      AccountModel.aggregate<{ _id: string | null; total: number }>([
        {
          $match: {
            workspaceId: new mongoose.Types.ObjectId(workspaceId),
            isArchived: false,
          },
        },
        {
          $group: {
            _id: "$currency",
            total: { $sum: "$cachedBalance" },
          },
        },
      ]),
    ]);

    const byCurrency: CurrencyBalanceRow[] = rows.map((row) => ({
      currency: resolveAccountCurrency(row._id, baseCurrency),
      totalMinor: row.total,
    }));

    return summarizeBalances(byCurrency, baseCurrency, exchangeRates);
  }

  /** Sum of every account's cached balance — only valid for single-currency workspaces. */
  async getWorkspaceTotalBalance(workspaceId: string): Promise<number> {
    const summary = await this.getWorkspaceBalanceSummary(workspaceId);
    if (summary.byCurrency.length === 1) {
      return summary.byCurrency[0]?.totalMinor ?? 0;
    }
    return summary.convertedTotalMinor ?? summary.partialConvertedTotalMinor;
  }

  /**
   * Rename and/or correct the opening balance. The live balance moves by the
   * difference in the same DB transaction, so recorded transactions keep their
   * effect: balance = opening + income − expense ± transfers still holds.
   */
  async update(
    accountId: string,
    workspaceId: string,
    updates: { name: string; openingBalance: number },
  ) {
    if (!mongoose.Types.ObjectId.isValid(accountId)) return null;
    const mongooseInstance = await connectToDatabase();

    return runInTransaction(mongooseInstance, async (session) => {
      const account = await AccountModel.findOne({
        _id: accountId,
        workspaceId,
        isArchived: false,
      }).session(session);
      if (!account) return null;

      const openingMinor = toMinorUnits(updates.openingBalance);
      const delta = openingMinor - account.openingBalance;
      account.name = updates.name;
      account.openingBalance = openingMinor;
      account.cachedBalance = account.cachedBalance + delta;
      await account.save({ session });
      return account.toObject();
    });
  }

  async archive(accountId: string, workspaceId: string) {
    await connectToDatabase();
    return AccountModel.findOneAndUpdate(
      { _id: accountId, workspaceId, isArchived: false },
      { isArchived: true },
      { returnDocument: "after" },
    ).lean();
  }

  /**
   * Atomically adjusts an account's cached balance by a signed delta (in
   * minor units). This is what the Transactions feature will call inside
   * the SAME database transaction that creates/updates/deletes a Transaction
   * document — never as a separate, un-synchronized write.
   *
   * Uses MongoDB's `$inc` so concurrent adjustments to the same account
   * (e.g. two transactions saved at nearly the same time) don't race and
   * silently drop one of the updates the way a read-modify-write would.
   */
  async adjustBalance(
    accountId: string,
    deltaMinorUnits: number,
    session?: ClientSession | null,
  ) {
    await connectToDatabase();
    return AccountModel.findByIdAndUpdate(
      accountId,
      { $inc: { cachedBalance: deltaMinorUnits } },
      { returnDocument: "after", session },
    ).lean();
  }

  /**
   * Recomputes `cachedBalance` from scratch:
   * openingBalance + income − expense + transferIn − transferOut.
   *
   * Transfers must be included — omitting them would wipe transfer effects
   * and corrupt balances if this safety net is ever run.
   */
  async recalculateBalance(accountId: string) {
    await connectToDatabase();
    const account = await AccountModel.findById(accountId).lean();
    if (!account) return null;

    const accountObjectId = new mongoose.Types.ObjectId(accountId);

    const [[totals], [transferIn], [transferOut]] = await Promise.all([
      TransactionModel.aggregate<{ income: number; expense: number }>([
        { $match: { accountId: accountObjectId, isArchived: false } },
        {
          $group: {
            _id: null,
            income: { $sum: { $cond: [{ $eq: ["$type", "income"] }, "$amount", 0] } },
            expense: { $sum: { $cond: [{ $eq: ["$type", "expense"] }, "$amount", 0] } },
          },
        },
      ]),
      TransferModel.aggregate<{ total: number }>([
        { $match: { toAccountId: accountObjectId, isArchived: false } },
        { $group: { _id: null, total: { $sum: { $ifNull: ["$toAmount", "$amount"] } } } },
      ]),
      TransferModel.aggregate<{ total: number }>([
        { $match: { fromAccountId: accountObjectId, isArchived: false } },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]),
    ]);

    const recalculated = computeAccountBalanceMinor({
      openingBalance: account.openingBalance,
      incomeTotal: totals?.income ?? 0,
      expenseTotal: totals?.expense ?? 0,
      transferInTotal: transferIn?.total ?? 0,
      transferOutTotal: transferOut?.total ?? 0,
    });

    return AccountModel.findByIdAndUpdate(
      accountId,
      { cachedBalance: recalculated },
      { returnDocument: "after" },
    ).lean();
  }
}

export const accountsRepository = new AccountsRepository();
