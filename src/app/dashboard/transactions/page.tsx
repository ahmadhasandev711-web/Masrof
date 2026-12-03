import { requireSession } from "@/features/auth/session";
import { getActiveWorkspaceForPage } from "@/features/workspaces/page-gate";
import { canWorkspaceWrite, getWorkspaceAccess } from "@/features/workspaces/access";
import { accountsService } from "@/features/accounts/accounts.service";
import { categoriesService } from "@/features/categories/categories.service";
import { transactionsService } from "@/features/transactions/transactions.service";
import { resolveAccountCurrency, parseExchangeRates } from "@/lib/currency";
import type { SupportedCurrency } from "@/models/workspace";
import { transfersService } from "@/features/transfers/transfers.service";
import { clientsService } from "@/features/clients/clients.service";
import { projectsService } from "@/features/projects/projects.service";
import { transactionFiltersSchema } from "@/features/transactions/schemas";
import { TransactionCreationManager } from "@/features/transactions/components/transaction-creation-manager";
import { TransactionSummaryCards } from "@/features/transactions/components/transaction-summary-cards";
import { TransactionTabs } from "@/features/transactions/components/transaction-tabs";
import { TransactionFiltersForm } from "@/features/transactions/components/transaction-filters";
import { TransactionList } from "@/features/transactions/components/transaction-list";
import { TransactionPagination } from "@/features/transactions/components/pagination";
import { ExportTransactionsExcelButton } from "@/features/transactions/components/export-excel-button";
import { TransferList } from "@/features/transfers/components/transfer-list";
import { getWorkspacePlanContext } from "@/features/subscriptions/data";
import { getLocale, getTranslations } from "next-intl/server";
import { mapPlainCategoryToOption } from "@/features/categories/map-options";
import type { AppLocale } from "@/i18n/config";

type SearchParams = Record<string, string | undefined>;

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await requireSession();
  const locale = (await getLocale()) as AppLocale;
  const t = await getTranslations("pages.transactions");
  const { activeWorkspace, redirect } = await getActiveWorkspaceForPage(session.user.id);
  if (redirect) return redirect;
  const workspaceId = activeWorkspace._id.toString();
  const [{ plan }, access] = await Promise.all([
    getWorkspacePlanContext(session.user.id, workspaceId),
    getWorkspaceAccess(session.user.id, workspaceId),
  ]);
  const canWrite = canWorkspaceWrite(access.membership.role);

  const rawParams = await searchParams;
  const activeTab = rawParams.tab === "transfers" ? "transfers" : "transactions";

  const isExplicitAll = rawParams.datePreset === "all";
  const hasExplicitDate = Boolean(rawParams.dateFrom || rawParams.dateTo);

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

  const effectiveDateFrom = isExplicitAll ? undefined : (rawParams.dateFrom ?? (hasExplicitDate ? undefined : todayStr));
  const effectiveDateTo = isExplicitAll ? undefined : (rawParams.dateTo ?? (hasExplicitDate ? undefined : todayStr));
  const effectiveDatePreset = isExplicitAll
    ? "all"
    : rawParams.datePreset ?? (!hasExplicitDate ? "today" : undefined);

  const filters = transactionFiltersSchema.parse({
    workspaceId,
    type: rawParams.type || undefined,
    accountId: rawParams.accountId || undefined,
    categoryId: rawParams.categoryId || undefined,
    dateFrom: effectiveDateFrom || undefined,
    dateTo: effectiveDateTo || undefined,
    search: rawParams.search || undefined,
    page: rawParams.page || 1,
    pageSize: rawParams.pageSize || 20,
  });

  const [accounts, categories, transactionsResult, transfersResult, transfersCount, clients, projects] = await Promise.all([
    accountsService.listForWorkspace(workspaceId),
    categoriesService.listForWorkspace(workspaceId),
    transactionsService.list(filters),
    activeTab === "transfers"
      ? transfersService.listPaginated(workspaceId, Number(rawParams.page || 1), Number(rawParams.pageSize || 20))
      : Promise.resolve({ items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 }),
    transfersService.countForWorkspace(workspaceId),
    clientsService.listForWorkspace(workspaceId),
    projectsService.listForWorkspace(workspaceId),
  ]);

  const accountOptions = accounts.map((a) => ({
    id: String(a._id),
    name: a.name,
    currency: resolveAccountCurrency(a.currency, activeWorkspace.currency as SupportedCurrency),
  }));
  const accountCurrencies = Object.fromEntries(accountOptions.map((a) => [a.id, a.currency]));
  const categoryOptions = categories.map((c) => mapPlainCategoryToOption(c, locale));

  const clientOptions = clients.map((c) => ({
    id: String(c._id),
    name: c.name,
    phone: c.phone,
  }));

  const projectOptions = projects.map((p) => ({
    id: String(p._id),
    name: p.name,
  }));

  return (
    <div className="flex w-full max-w-5xl flex-col gap-5">
      {/* 1. Header with Title & Quick Action Modals */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-neutral-900 dark:text-[#ECEAE4] sm:text-2xl">{t("title")}</h1>
          <p className="text-xs text-neutral-500 dark:text-[#9AA39F] mt-0.5">{activeWorkspace.name}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {plan.csvExport ? (
            <ExportTransactionsExcelButton
              workspaceId={workspaceId}
              filters={{
                type: rawParams.type,
                accountId: rawParams.accountId,
                categoryId: rawParams.categoryId,
                dateFrom: effectiveDateFrom,
                dateTo: effectiveDateTo,
                search: rawParams.search,
              }}
            />
          ) : null}

          {canWrite ? (
            <TransactionCreationManager
              workspaceId={workspaceId}
              accounts={accountOptions}
              categories={categoryOptions}
              clients={clientOptions}
              projects={projectOptions}
              defaultProjectId={rawParams.projectId}
              ocrReceipts={plan.ocrReceipts}
              aiCategory={plan.aiCategory}
              baseCurrency={activeWorkspace.currency as SupportedCurrency}
              exchangeRates={parseExchangeRates(activeWorkspace.exchangeRates)}
              canUseMultiCurrency={plan.multiCurrency}
              canWrite={canWrite}
            />
          ) : (
            <span className="rounded-lg bg-neutral-100 dark:bg-[#1E2824] px-3 py-1.5 text-xs text-neutral-600 dark:text-[#9AA39F]">
              {t("viewerReadOnly")}
            </span>
          )}
        </div>
      </div>

      {/* 2. Top Summary Metric Cards */}
      <TransactionSummaryCards
        totalIncome={transactionsResult.summary.totalIncome}
        totalExpense={transactionsResult.summary.totalExpense}
        net={transactionsResult.summary.net}
        totalCount={transactionsResult.total}
        currency={activeWorkspace.currency}
      />

      {/* 3. Ledger vs Transfers Segmented Tabs */}
      <TransactionTabs
        activeTab={activeTab}
        transactionsCount={transactionsResult.total}
        transfersCount={transfersCount}
        searchParams={rawParams}
      />

      {/* 4. Tab Content */}
      {activeTab === "transfers" ? (
        <>
          <TransferList
            transfers={transfersResult.items}
            workspaceId={workspaceId}
            currency={activeWorkspace.currency}
            canWrite={canWrite}
          />

          <TransactionPagination
            page={transfersResult.page}
            totalPages={transfersResult.totalPages}
            totalItems={transfersResult.total}
            pageSize={transfersResult.pageSize}
            searchParams={rawParams}
          />
        </>
      ) : (
        <>
          {/* Smart Filter Bar */}
          <TransactionFiltersForm
            accounts={accountOptions}
            categories={categoryOptions}
            currentFilters={{
              ...rawParams,
              dateFrom: effectiveDateFrom,
              dateTo: effectiveDateTo,
              datePreset: effectiveDatePreset,
            }}
          />

          {/* Transactions List */}
          <TransactionList
            transactions={transactionsResult.items}
            workspaceId={workspaceId}
            accountCurrencies={accountCurrencies}
            accounts={accountOptions.map(({ id, name }) => ({ id, name }))}
            categories={categoryOptions}
            workspaceCurrency={activeWorkspace.currency}
            canWrite={canWrite}
          />

          {/* Pagination Bar */}
          <TransactionPagination
            page={transactionsResult.page}
            totalPages={transactionsResult.totalPages}
            totalItems={transactionsResult.total}
            pageSize={transactionsResult.pageSize}
            searchParams={rawParams}
          />
        </>
      )}
    </div>
  );
}
