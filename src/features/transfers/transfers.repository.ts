import "server-only";

import { unstable_cache } from "next/cache";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/mongoose";
import { runInTransaction } from "@/lib/db/transaction";
import { toPlain } from "@/lib/db/plain";
import { CACHE_TAGS } from "@/lib/cache-tags";
import { TransferModel } from "@/models/transfer";
import { AccountModel } from "@/models/account";
import { accountsRepository } from "@/features/accounts/accounts.repository";
import { toMinorUnits } from "@/lib/money";
import { resolveAccountCurrency, type SupportedCurrency } from "@/lib/currency";
import { getWorkspaceExchangeContext } from "@/features/workspaces/exchange-context";
import { AppError } from "@/server/kernel/errors";
import {
  computeTransferAmounts,
  resolveDefaultTransferRate,
} from "@/features/transfers/transfer-math";
import type { CreateTransferInput } from "@/features/transfers/schemas";
import type { TransferListItem } from "@/features/transfers/types";

export class InvalidTransferError extends AppError {
  constructor(code: string) {
    super(code, code, 400);
    this.name = "InvalidTransferError";
  }
}

export type TransfersPage = {
  items: TransferListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

async function assertAccountsInWorkspace(
  workspaceId: string,
  fromAccountId: string,
  toAccountId: string,
  session: mongoose.ClientSession | null = null,
) {
  // MongoDB sessions are not concurrent — one operation at a time per session.
  const fromAccount = await AccountModel.findOne({
    _id: fromAccountId,
    workspaceId,
    isArchived: false,
  }).session(session);

  const toAccount = await AccountModel.findOne({
    _id: toAccountId,
    workspaceId,
    isArchived: false,
  }).session(session);

  if (!fromAccount) {
    throw new InvalidTransferError("sourceAccountNotFound");
  }
  if (!toAccount) {
    throw new InvalidTransferError("destinationAccountNotFound");
  }

  // A missing currency means the workspace currency, same as every balance read.
  const { baseCurrency, exchangeRates } = await getWorkspaceExchangeContext(workspaceId);
  const fromCurrency = resolveAccountCurrency(fromAccount.currency, baseCurrency);
  const toCurrency = resolveAccountCurrency(toAccount.currency, baseCurrency);

  return { fromAccount, toAccount, fromCurrency, toCurrency, baseCurrency, exchangeRates };
}

async function queryTransfersPage(workspaceId: string, skip: number, limit: number) {
  await connectToDatabase();
  const { baseCurrency } = await getWorkspaceExchangeContext(workspaceId);

  const [transfers, total] = await Promise.all([
    TransferModel.find({ workspaceId, isArchived: false })
      .sort({ transferDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate("fromAccountId", "name currency")
      .populate("toAccountId", "name currency")
      .lean(),
    TransferModel.countDocuments({ workspaceId, isArchived: false }),
  ]);

  const items = toPlain(
    transfers.map((transfer): TransferListItem => {
      const from = transfer.fromAccountId as { _id?: unknown; name?: string; currency?: string | null } | null;
      const to = transfer.toAccountId as { _id?: unknown; name?: string; currency?: string | null } | null;

      const fromCurrency = resolveAccountCurrency(from?.currency, baseCurrency);
      const toCurrency = resolveAccountCurrency(
        (transfer as { toCurrency?: string | null }).toCurrency ?? to?.currency,
        baseCurrency,
      );
      const toAmount = (transfer as { toAmount?: number | null }).toAmount ?? undefined;
      const exchangeRate = (transfer as { exchangeRate?: number | null }).exchangeRate ?? null;

      return {
        _id: String(transfer._id),
        amount: transfer.amount,
        toAmount,
        transferDate: new Date(transfer.transferDate).toISOString(),
        description: transfer.description ?? "",
        fromAccountName: from?.name ?? "—",
        toAccountName: to?.name ?? "—",
        currency: fromCurrency,
        toCurrency,
        exchangeRate,
      };
    }),
  );

  return { items, total };
}

export class TransfersRepository {
  async getAccountCurrencies(
    workspaceId: string,
    fromAccountId: string,
    toAccountId: string,
  ): Promise<{ fromCurrency: SupportedCurrency; toCurrency: SupportedCurrency } | null> {
    await connectToDatabase();
    const [{ baseCurrency }, fromAccount, toAccount] = await Promise.all([
      getWorkspaceExchangeContext(workspaceId),
      AccountModel.findOne({ _id: fromAccountId, workspaceId, isArchived: false })
        .select("currency")
        .lean(),
      AccountModel.findOne({ _id: toAccountId, workspaceId, isArchived: false })
        .select("currency")
        .lean(),
    ]);
    if (!fromAccount || !toAccount) return null;
    return {
      fromCurrency: resolveAccountCurrency(fromAccount.currency, baseCurrency),
      toCurrency: resolveAccountCurrency(toAccount.currency, baseCurrency),
    };
  }

  async create(input: CreateTransferInput, userId: string) {
    const mongooseInstance = await connectToDatabase();

    return runInTransaction(mongooseInstance, async (session) => {
      const existing = await TransferModel.findOne({
        workspaceId: input.workspaceId,
        idempotencyKey: input.idempotencyKey,
        isArchived: false,
      }).session(session);

      if (existing) {
        return existing._id.toString();
      }

      const { fromAccount, fromCurrency, toCurrency, baseCurrency, exchangeRates } =
        await assertAccountsInWorkspace(
          input.workspaceId,
          input.fromAccountId,
          input.toAccountId,
          session,
        );

      const workspaceDefaultRate = resolveDefaultTransferRate(
        fromCurrency,
        toCurrency,
        baseCurrency,
        exchangeRates,
      );

      let computed: ReturnType<typeof computeTransferAmounts>;
      try {
        computed = computeTransferAmounts({
          amountMajor: input.amount,
          fromCurrency,
          toCurrency,
          exchangeRate: input.exchangeRate,
          targetAmountMajor: input.targetAmount,
          workspaceDefaultRate,
        });
      } catch (err) {
        if (err instanceof Error && err.message === "EXCHANGE_RATE_REQUIRED") {
          throw new InvalidTransferError("transferExchangeRateRequired");
        }
        throw new InvalidTransferError("transferExchangeRateInvalid");
      }

      if (fromAccount.cachedBalance < computed.fromAmountMinor) {
        throw new InvalidTransferError("insufficientBalance");
      }

      const [transfer] = await TransferModel.create(
        [
          {
            workspaceId: input.workspaceId,
            fromAccountId: input.fromAccountId,
            toAccountId: input.toAccountId,
            amount: computed.fromAmountMinor,
            toAmount: computed.toAmountMinor,
            fromCurrency,
            toCurrency,
            exchangeRate: computed.isCrossCurrency ? computed.effectiveRate : null,
            transferDate: input.transferDate,
            description: input.description,
            notes: input.notes,
            createdBy: userId,
            idempotencyKey: input.idempotencyKey,
          },
        ],
        { session },
      );

      await accountsRepository.adjustBalance(
        input.fromAccountId,
        -computed.fromAmountMinor,
        session,
      );
      await accountsRepository.adjustBalance(
        input.toAccountId,
        computed.toAmountMinor,
        session,
      );

      return transfer._id.toString();
    });
  }

  async archive(transferId: string, workspaceId: string) {
    const mongooseInstance = await connectToDatabase();

    return runInTransaction(mongooseInstance, async (session) => {
      const existing = await TransferModel.findOne({
        _id: transferId,
        workspaceId,
        isArchived: false,
      }).session(session);

      if (!existing) {
        throw new InvalidTransferError("transferNotFound");
      }

      const creditToReverse = existing.toAmount ?? existing.amount;
      await accountsRepository.adjustBalance(String(existing.fromAccountId), existing.amount, session);
      await accountsRepository.adjustBalance(String(existing.toAccountId), -creditToReverse, session);

      existing.isArchived = true;
      await existing.save({ session });
    });
  }

  listForWorkspace = unstable_cache(
    async (workspaceId: string, limit = 20) => {
      const { items } = await queryTransfersPage(workspaceId, 0, limit);
      return items;
    },
    ["transfers-for-workspace"],
    { revalidate: 30, tags: [CACHE_TAGS.transfers] },
  );

  async listPaginated(
    workspaceId: string,
    page = 1,
    pageSize = 20,
  ): Promise<TransfersPage> {
    const skip = (page - 1) * pageSize;
    const { items, total } = await queryTransfersPage(workspaceId, skip, pageSize);
    return {
      items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  countForWorkspace = unstable_cache(
    async (workspaceId: string) => {
      await connectToDatabase();
      return TransferModel.countDocuments({ workspaceId, isArchived: false });
    },
    ["transfers-count-for-workspace"],
    { revalidate: 30, tags: [CACHE_TAGS.transfers] },
  );
}

export const transfersRepository = new TransfersRepository();
