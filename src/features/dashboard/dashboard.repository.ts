import "server-only";

import { accountsRepository } from "@/features/accounts/accounts.repository";
import { transactionsRepository } from "@/features/transactions/transactions.repository";
import { summarizeAccountLiquidity } from "@/features/accounts/liquidity";
import { getWorkspaceExchangeContext } from "@/features/workspaces/exchange-context";

/**
 * Dashboard reads compose account + transaction persistence — no local mongoose
 * collections. Kept as a repository so mobile/web share one overview entrypoint.
 */
export class DashboardRepository {
  async getOverview(workspaceId: string) {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [balanceSummary, monthSummary, accounts, exchangeContext] = await Promise.all([
      accountsRepository.getWorkspaceBalanceSummary(workspaceId),
      transactionsRepository.getWorkspaceSummary(workspaceId, {
        from: startOfMonth,
        to: now,
      }),
      accountsRepository.listForWorkspace(workspaceId),
      getWorkspaceExchangeContext(workspaceId),
    ]);

    const liquidity = summarizeAccountLiquidity(
      accounts,
      exchangeContext.baseCurrency,
      exchangeContext.exchangeRates,
    );

    return {
      totalBalance: liquidity.netTotalMinor,
      liquidity,
      balanceSummary,
      monthSummary,
    };
  }
}

export const dashboardRepository = new DashboardRepository();
