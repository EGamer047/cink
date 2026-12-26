export const DASHBOARD_INITIAL_WAIT_MS = 1500;

export function dashboardLoadingState(
  workspaceReady: boolean, healthReady: boolean, summaryReady: boolean, waitExpired: boolean
): "waiting" | "partial" | "ready" {
  if (workspaceReady && healthReady && summaryReady) return "ready";
  return waitExpired ? "partial" : "waiting";
}
