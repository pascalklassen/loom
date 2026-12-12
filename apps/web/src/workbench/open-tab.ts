// Opening a tab is a navigation: the URL names the active tab
// (docs/decisions/frontend-state.md), and the workbench opens what it names.

import type { AnyRouter } from "@tanstack/react-router";

/** The route that renders the workbench; every place inside it shares one dockview. */
export const workbenchRouteId = "/_workbench";

/**
 * Opens a tab (`settings`, `file:src/app.ts`) where the person is. Outside the
 * workbench, on one of the older pages, it opens the workbench with nothing
 * chosen.
 */
export function openTab(router: AnyRouter, tab: string): void {
  const inWorkbench = router.state.matches.some((match) => match.routeId === workbenchRouteId);
  void router.navigate(
    inWorkbench
      ? { to: ".", search: (prev: Record<string, unknown>) => ({ ...prev, tab }) }
      : { to: "/", search: { tab } },
  );
}
