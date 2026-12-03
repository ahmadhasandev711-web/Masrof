import "server-only";

import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/mongoose";
import { resolveCategoryLabelFromPopulated } from "@/features/categories/labels";
import type { AppLocale } from "@/i18n/config";
import { runInTransaction } from "@/lib/db/transaction";
import { TransactionModel } from "@/models/transaction";
import { AccountModel } from "@/models/account";
import { CategoryModel } from "@/models/category";
import { ClientModel } from "@/models/client";
import { ProjectModel } from "@/models/project";
import { InvoicePaymentModel } from "@/models/invoice-payment";
import { InvoiceModel } from "@/models/invoice";
import { DebtPaymentModel } from "@/models/debt-payment";
import { toMinorUnits } from "@/lib/money";
import { resolveAccountCurrency } from "@/lib/currency";
import { transactionAccountCurrencyStages } from "@/lib/currency/transaction-pipeline";
import {
  mergeConversionMeta,
  sumAmountsInBase,
  type ConversionMeta,
} from "@/lib/currency/report-conversion";
import { getWorkspaceExchangeContext } from "@/features/workspaces/exchange-context";
import { InvalidReferenceError } from "@/server/kernel/errors";
import type {
  CreateTransactionInput,
  UpdateTransactionInput,
  TransactionFilters,
} from "@/features/transactions/schemas";

export class InvalidTransactionReferenceError extends InvalidReferenceError {
  constructor(code: string) {
    super(code, code);
    this.name = "InvalidTransactionReferenceError";
  }
}

/** A transaction's signed effect on its account's balance: +amount for income, -amount for expense. */
function balanceDelta(type: "income" | "expense", amountMinorUnits: number): number {
  return type === "income" ? amountMinorUnits : -amountMinorUnits;
}

/**
 * Confirms references belong to the workspace (read-only, no session).
 * Run before opening a MongoDB transaction to keep the transaction short.
 */
async function validateReferencesBelongToWorkspace(
  workspaceId: string,
  accountId: string,
  categoryId: string,
  clientId?: string,
  projectId?: string,
) {
  const [account, category, client, project] = await Promise.all([
    AccountModel.findOne({
      _id: accountId,
      workspaceId,
      isArchived: false,
    }),
    CategoryModel.findOne({
      _id: categoryId,
      isArchived: false,
      $or: [{ workspaceId: null }, { workspaceId }],
    }),
    clientId
      ? ClientModel.findOne({ _id: clientId, workspaceId, isArchived: false })
      : Promise.resolve(null),
    projectId
      ? ProjectModel.findOne({ _id: projectId, workspaceId, isArchived: false })
      : Promise.resolve(null),
  ]);

  if (!account) {
    throw new InvalidTransactionReferenceError("accountNotFound");
  }
  if (!category) {
    throw new InvalidTransactionReferenceError("categoryNotFound");
  }

  if (clientId && !client) {
    throw new InvalidTransactionReferenceError("clientNotFound");
  }

  if (projectId && !project) {
    throw new InvalidTransactionReferenceError("projectNotFound");
  }
}

function transactionReferenceLookupStages(): mongoose.PipelineStage[] {
  const references = [
    { field: "accountId", collection: AccountModel.collection.name },
    { field: "categoryId", collection: CategoryModel.collection.name },
    { field: "clientId", collection: ClientModel.collection.name },
    { field: "projectId", collection: ProjectModel.collection.name },
  ];

  return references.flatMap(({ field, collection }) => {
    const resultField = `${field}Ref`;
    return [
      {
        $lookup: {
          from: collection,
          let: { referenceId: `$${field}` },
          pipeline: [
            { $match: { $expr: { $eq: ["$_id", "$$referenceId"] } } },
            { $project: { name: 1, ...(field === "categoryId" ? { icon: 1 } : {}) } },
          ],
          as: resultField,
        },
      },
      { $set: { [field]: { $arrayElemAt: [`$${resultField}`, 0] } } },
      { $unset: resultField },
    ] as mongoose.PipelineStage[];
  });
}

/**
 * Marks transactions that were booked by an invoice payment or a debt payment.
 * Those belong to the payment: they're corrected by voiding the payment, not
 * by editing/deleting the transaction (that left invoices "paid" with no money).
 * Adds `linkedInvoiceId`, `linkedInvoiceNumber` and `linkedDebt`.
 */
function paymentLinkLookupStages(): mongoose.PipelineStage[] {
  return [
    {
      $lookup: {
        from: InvoicePaymentModel.collection.name,
        let: { txId: "$_id" },
        pipeline: [
          { $match: { $expr: { $eq: ["$transactionId", "$$txId"] }, isArchived: false } },
          { $project: { invoiceId: 1 } },
          {
            $lookup: {
              from: InvoiceModel.collection.name,
              localField: "invoiceId",
              foreignField: "_id",
              pipeline: [{ $project: { invoiceNumber: 1 } }],
              as: "invoice",
            },
          },
        ],
        as: "invoicePaymentRef",
      },
    },
    {
      $lookup: {
        from: DebtPaymentModel.collection.name,
        let: { txId: { $toString: "$_id" } },
        pipeline: [
          { $match: { $expr: { $eq: ["$transactionId", "$$txId"] } } },
          { $project: { _id: 1 } },
        ],
        as: "debtPaymentRef",
      },
    },
    {
      $set: {
        linkedInvoiceId: { $arrayElemAt: ["$invoicePaymentRef.invoiceId", 0] },
        linkedInvoiceNumber: {
          $arrayElemAt: [{ $arrayElemAt: ["$invoicePaymentRef.invoice.invoiceNumber", 0] }, 0],
        },
        linkedDebt: { $gt: [{ $size: "$debtPaymentRef" }, 0] },
      },
    },
    { $unset: ["invoicePaymentRef", "debtPaymentRef"] },
  ];
}

/** Throws when a transaction belongs to an invoice or debt payment (see paymentLinkLookupStages). */
async function assertNotPaymentTransaction(
  transactionId: mongoose.Types.ObjectId,
  workspaceId: string,
  session: mongoose.ClientSession | null,
) {
  const invoicePayment = await InvoicePaymentModel.findOne({
    workspaceId,
    transactionId,
    isArchived: false,
  })
    .select("_id")
    .session(session)
    .lean();
  if (invoicePayment) {
    throw new InvalidTransactionReferenceError("transactionLinkedToInvoicePayment");
  }
  const debtPayment = await DebtPaymentModel.findOne({
    workspaceId,
    transactionId: String(transactionId),
  })
    .select("_id")
    .session(session)
    .lean();
  if (debtPayment) {
    throw new InvalidTransactionReferenceError("transactionLinkedToDebtPayment");
  }
}

/**
 * Confirms references inside an active MongoDB session (for updates).
 * MongoDB sessions are not concurrent — one operation at a time per session.
 */
async function assertReferencesBelongToWorkspace(
  workspaceId: string,
  accountId: string,
  categoryId: string,
  session: mongoose.ClientSession | null = null,
  /**
   * The transaction's current account/category. Keeping one that was archived
   * since is allowed (so an old transaction can still be corrected); switching
   * TO an archived one is not.
   */
  current?: { accountId: string; categoryId: string },
) {
  const keepsAccount = current?.accountId === String(accountId);
  const keepsCategory = current?.categoryId === String(categoryId);

  const account = await AccountModel.findOne({
    _id: accountId,
    workspaceId,
    ...(keepsAccount ? {} : { isArchived: false }),
  }).session(session);

  const category = await CategoryModel.findOne({
    _id: categoryId,
    ...(keepsCategory ? {} : { isArchived: false }),
    $or: [{ workspaceId: null }, { workspaceId }],
  }).session(session);

  if (!account) {
    throw new InvalidTransactionReferenceError("accountNotFound");
  }
  if (!category) {
    throw new InvalidTransactionReferenceError("categoryNotFound");
  }
}

const TRANSACTION_EXPORT_MAX_ROWS = 5000;

export type WorkspaceSummary = {
  income: number | null;
  expense: number | null;
  net: number | null;
  partialIncome: number;
  partialExpense: number;
  partialNet: number;
} & ConversionMeta;

export type RecentTransactionItem = {
  _id: string;
  type: "income" | "expense";
  amount: number;
  description?: string;
  transactionDate: Date;
  accountName?: string;
  categoryName?: string;
  categorySlug?: string | null;
};

export class TransactionsRepository {
  /**
   * Creates a transaction AND applies its effect to the account's cached
   * balance inside a single MongoDB transaction.
   */
  async create(input: CreateTransactionInput, userId: string) {
    await connectToDatabase();
    await validateReferencesBelongToWorkspace(
      input.workspaceId,
      input.accountId,
      input.categoryId,
      input.clientId,
      input.projectId,
    );

    const mongooseInstance = await connectToDatabase();

    return runInTransaction(mongooseInstance, async (session) => {
      const existing = await TransactionModel.findOne({
        workspaceId: input.workspaceId,
        idempotencyKey: input.idempotencyKey,
        isArchived: false,
      }).session(session);

      if (existing) {
        return existing._id.toString();
      }

      const amountMinorUnits = toMinorUnits(input.amount);

      const [transaction] = await TransactionModel.create(
        [
          {
            workspaceId: input.workspaceId,
            accountId: input.accountId,
            categoryId: input.categoryId,
            type: input.type,
            amount: amountMinorUnits,
            transactionDate: input.transactionDate,
            description: input.description,
            notes: input.notes,
            clientId: input.clientId || null,
            projectId: input.projectId || null,
            attachmentUrl: input.attachmentUrl || null,
            attachmentName: input.attachmentName || null,
            createdBy: userId,
            idempotencyKey: input.idempotencyKey,
          },
        ],
        { session },
      );

      await AccountModel.findByIdAndUpdate(
        input.accountId,
        { $inc: { cachedBalance: balanceDelta(input.type, amountMinorUnits) } },
        { session },
      );

      return transaction._id.toString();
    });
  }

  /**
   * Updates a transaction: reverse old balance effect, apply new, in one MongoDB txn.
   */
  async update(input: UpdateTransactionInput, workspaceId: string) {
    const mongooseInstance = await connectToDatabase();

    return runInTransaction(mongooseInstance, async (session) => {
      const existing = await TransactionModel.findOne({
        _id: input.transactionId,
        workspaceId,
        isArchived: false,
      }).session(session);

      if (!existing) {
        throw new InvalidTransactionReferenceError("transactionNotFound");
      }

      await assertNotPaymentTransaction(existing._id, workspaceId, session);

      await assertReferencesBelongToWorkspace(
        workspaceId,
        input.accountId,
        input.categoryId,
        session,
        { accountId: String(existing.accountId), categoryId: String(existing.categoryId) },
      );

      const newAmountMinorUnits = toMinorUnits(input.amount);

      await AccountModel.findByIdAndUpdate(
        existing.accountId,
        { $inc: { cachedBalance: -balanceDelta(existing.type, existing.amount) } },
        { session },
      );

      await AccountModel.findByIdAndUpdate(
        input.accountId,
        { $inc: { cachedBalance: balanceDelta(input.type, newAmountMinorUnits) } },
        { session },
      );

      existing.accountId = new mongoose.Types.ObjectId(input.accountId);
      existing.categoryId = new mongoose.Types.ObjectId(input.categoryId);
      existing.type = input.type;
      existing.amount = newAmountMinorUnits;
      existing.transactionDate = input.transactionDate;
      existing.description = input.description ?? "";
      existing.notes = input.notes ?? "";

      await existing.save({ session });
    });
  }

  /** Soft-deletes a transaction and reverses its effect on the account balance. */
  async archive(transactionId: string, workspaceId: string) {
    const mongooseInstance = await connectToDatabase();

    return runInTransaction(mongooseInstance, async (session) => {
      const existing = await TransactionModel.findOne({
        _id: transactionId,
        workspaceId,
        isArchived: false,
      }).session(session);

      if (!existing) {
        throw new InvalidTransactionReferenceError("transactionNotFound");
      }

      await assertNotPaymentTransaction(existing._id, workspaceId, session);

      await AccountModel.findByIdAndUpdate(
        existing.accountId,
        { $inc: { cachedBalance: -balanceDelta(existing.type, existing.amount) } },
        { session },
      );

      existing.isArchived = true;
      await existing.save({ session });
    });
  }

  /** Filtered, sorted, paginated transaction list — the main /transactions screen query. */
  async list(filters: TransactionFilters) {
    await connectToDatabase();

    const query: Record<string, unknown> = {
      workspaceId: filters.workspaceId,
      isArchived: false,
    };

    if (filters.type) query.type = filters.type;
    if (filters.accountId) query.accountId = filters.accountId;
    if (filters.categoryId) query.categoryId = filters.categoryId;

    if (filters.dateFrom || filters.dateTo) {
      const dateToAdjusted = filters.dateTo ? new Date(filters.dateTo) : undefined;
      if (dateToAdjusted && !isNaN(dateToAdjusted.getTime())) {
        dateToAdjusted.setHours(23, 59, 59, 999);
      }
      query.transactionDate = {
        ...(filters.dateFrom ? { $gte: filters.dateFrom } : {}),
        ...(dateToAdjusted ? { $lte: dateToAdjusted } : {}),
      };
    }

    if (filters.search) {
      query.description = { $regex: filters.search, $options: "i" };
    }

    const skip = (filters.page - 1) * filters.pageSize;
    const aggregationQuery = {
      ...query,
      workspaceId: new mongoose.Types.ObjectId(filters.workspaceId),
      ...(filters.accountId ? { accountId: new mongoose.Types.ObjectId(filters.accountId) } : {}),
      ...(filters.categoryId ? { categoryId: new mongoose.Types.ObjectId(filters.categoryId) } : {}),
    };

    const [items, total, summaryGroups] = await Promise.all([
      TransactionModel.aggregate([
        { $match: aggregationQuery },
        { $sort: { transactionDate: -1, createdAt: -1 } },
        { $skip: skip },
        { $limit: filters.pageSize },
        ...transactionReferenceLookupStages(),
        ...paymentLinkLookupStages(),
      ]),
      TransactionModel.countDocuments(query),
      TransactionModel.aggregate<{ _id: "income" | "expense"; sum: number }>([
        { $match: aggregationQuery },
        { $group: { _id: "$type", sum: { $sum: "$amount" } } },
      ]),
    ]);

    let totalIncome = 0;
    let totalExpense = 0;
    for (const group of summaryGroups) {
      if (group._id === "income") totalIncome = group.sum;
      if (group._id === "expense") totalExpense = group.sum;
    }
    const net = totalIncome - totalExpense;

    return {
      items,
      total,
      page: filters.page,
      pageSize: filters.pageSize,
      totalPages: Math.max(1, Math.ceil(total / filters.pageSize)),
      summary: {
        totalIncome,
        totalExpense,
        net,
      },
    };
  }

  /** All transactions matching filters (capped) for spreadsheet export. */
  async listForExport(filters: Omit<TransactionFilters, "page" | "pageSize">) {
    await connectToDatabase();

    const query: Record<string, unknown> = {
      workspaceId: filters.workspaceId,
      isArchived: false,
    };

    if (filters.type) query.type = filters.type;
    if (filters.accountId) query.accountId = filters.accountId;
    if (filters.categoryId) query.categoryId = filters.categoryId;

    if (filters.dateFrom || filters.dateTo) {
      query.transactionDate = {
        ...(filters.dateFrom ? { $gte: filters.dateFrom } : {}),
        ...(filters.dateTo ? { $lte: filters.dateTo } : {}),
      };
    }

    if (filters.search) {
      query.description = { $regex: filters.search, $options: "i" };
    }

    const [items, total] = await Promise.all([
      TransactionModel.find(query)
        .sort({ transactionDate: -1, createdAt: -1 })
        .limit(TRANSACTION_EXPORT_MAX_ROWS)
        .populate("accountId", "name")
        .populate("categoryId", "name nameEn icon slug")
        .populate("clientId", "name")
        .populate("projectId", "name")
        .lean(),
      TransactionModel.countDocuments(query),
    ]);

    return {
      items,
      total,
      truncated: total > TRANSACTION_EXPORT_MAX_ROWS,
    };
  }

  /** Income / expense / net totals for a workspace within an optional date range. */
  async getWorkspaceSummary(
    workspaceId: string,
    range?: { from?: Date; to?: Date },
  ): Promise<WorkspaceSummary> {
    await connectToDatabase();

    const { baseCurrency, exchangeRates } = await getWorkspaceExchangeContext(workspaceId);

    const match: Record<string, unknown> = {
      workspaceId: new mongoose.Types.ObjectId(workspaceId),
      isArchived: false,
    };

    if (range?.from || range?.to) {
      match.transactionDate = {
        ...(range.from ? { $gte: range.from } : {}),
        ...(range.to ? { $lte: range.to } : {}),
      };
    }

    const rows = await TransactionModel.aggregate<{
      _id: { currency: string | null; type: string };
      total: number;
    }>([
      { $match: match },
      ...transactionAccountCurrencyStages(baseCurrency),
      {
        $group: {
          _id: { currency: "$currency", type: "$type" },
          total: { $sum: "$amount" },
        },
      },
    ]);

    const incomeRows: Array<{ currency: typeof baseCurrency; amountMinor: number }> = [];
    const expenseRows: Array<{ currency: typeof baseCurrency; amountMinor: number }> = [];

    for (const row of rows) {
      const currency = resolveAccountCurrency(row._id.currency, baseCurrency);
      const entry = { currency, amountMinor: row.total };
      if (row._id.type === "income") incomeRows.push(entry);
      else expenseRows.push(entry);
    }

    const incomeResult = sumAmountsInBase(incomeRows, baseCurrency, exchangeRates);
    const expenseResult = sumAmountsInBase(expenseRows, baseCurrency, exchangeRates);
    const conversion = mergeConversionMeta(incomeResult, expenseResult);

    const income = incomeResult.totalMinor;
    const expense = expenseResult.totalMinor;
    const net =
      conversion.canConvertAll && income != null && expense != null ? income - expense : null;
    const partialIncome = incomeResult.partialTotalMinor;
    const partialExpense = expenseResult.partialTotalMinor;
    const partialNet = partialIncome - partialExpense;

    return {
      income,
      expense,
      net,
      partialIncome,
      partialExpense,
      partialNet,
      ...conversion,
    };
  }

  /** Newest active transactions for workspace home feed. */
  async getRecent(
    workspaceId: string,
    limit = 5,
    locale: AppLocale = "ar",
  ): Promise<RecentTransactionItem[]> {
    await connectToDatabase();
    const items = await TransactionModel.find({
      workspaceId,
      isArchived: false,
    })
      .sort({ transactionDate: -1, createdAt: -1 })
      .limit(limit)
      .populate("accountId", "name")
      .populate("categoryId", "name nameEn icon slug")
      .lean();

    return items.map((item) => ({
      _id: item._id.toString(),
      type: item.type as "income" | "expense",
      amount: item.amount,
      description: item.description || undefined,
      transactionDate: item.transactionDate,
      accountName: (item.accountId as { name?: string } | null)?.name,
      categoryName: resolveCategoryLabelFromPopulated(
        item.categoryId as { name?: string; nameEn?: string | null } | null,
        locale,
      ),
      categorySlug: (item.categoryId as { slug?: string } | null)?.slug ?? null,
    }));
  }
}

export const transactionsRepository = new TransactionsRepository();
