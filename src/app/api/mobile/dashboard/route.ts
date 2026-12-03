import { NextResponse } from "next/server";
import { mobileDashboardResponseSchema } from "@contracts/mobile/dashboard";
import { dashboardRepository } from "@/features/dashboard/dashboard.repository";
import { getDashboardAlerts } from "@/features/dashboard/alerts";
import {
  mobileErrorResponse,
  requireMobileSession,
  requireMobileWorkspace,
} from "@/lib/mobile/session";

export async function GET(request: Request) {
  const session = await requireMobileSession(request);
  if (session instanceof NextResponse) return session;

  const workspaceId = new URL(request.url).searchParams.get("workspaceId");
  const access = await requireMobileWorkspace(session.user.id, workspaceId, "read");
  if (access instanceof NextResponse) return access;

  try {
    const [overview, alerts] = await Promise.all([
      dashboardRepository.getOverview(access.workspaceId),
      getDashboardAlerts(access.workspaceId),
    ]);

    const body = mobileDashboardResponseSchema.parse({
      workspace: {
        id: access.workspaceId,
        name: access.workspace.name,
        currency: access.workspace.currency,
      },
      totalBalance: overview.totalBalance,
      monthIncome: overview.monthSummary.income ?? overview.monthSummary.partialIncome,
      monthExpense: overview.monthSummary.expense ?? overview.monthSummary.partialExpense,
      monthNet: overview.monthSummary.net ?? overview.monthSummary.partialNet,
      canConvertAll: overview.monthSummary.canConvertAll,
      budgetWarnings: alerts.budgetWarnings.length,
      dueRecurring: alerts.dueRecurring.length,
      receivableProjects: alerts.receivableProjects.length,
    });
    return NextResponse.json(body);
  } catch (error) {
    return mobileErrorResponse(error);
  }
}
