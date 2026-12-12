// Opening a tab is a navigation: the URL names the active tab
// (docs/decisions/frontend-state.md), and the workbench opens what it names.
// A dockable panel a link asks for (`?panel=inbox`) is named the same way.
// The tab is then what the person looks at: a phone's column shows it in
// place of the panel `?panel=` named, so opening one drops `?panel=`.

import type { AnyRouter } from "@tanstack/react-router";
import type { DockablePanel } from "../search.ts";
import { showPanel } from "./dock.ts";
import { useDockApi } from "./dock-api.ts";

/** The Workspace the router's place is in, or null at a Project or nowhere. */
export function workspaceIdIn(router: AnyRouter): string | null {
  for (const match of router.state.matches) {
    const { workspaceId } = match.params as { workspaceId?: string };
    if (workspaceId) return workspaceId;
  }
  return null;
}

/** The route that renders the workbench; every place inside it shares one dockview. */
export const workbenchRouteId = "/_workbench";

/**
 * Opens a tab (`settings`, `file:src/app.ts`) where the person is, and shows
 * it on a phone. Outside the workbench, on one of the older pages, it opens
 * the workbench with nothing chosen.
 */
export function openTab(router: AnyRouter, tab: string): void {
  const inWorkbench = router.state.matches.some((match) => match.routeId === workbenchRouteId);
  void router.navigate(
    inWorkbench
      ? { to: ".", search: (prev: Record<string, unknown>) => ({ ...prev, tab, panel: undefined }) }
      : { to: "/", search: { tab } },
  );
}

/**
 * Shows a dockable panel (`inbox`) where the person is, and names it in the
 * URL (`?panel=`) so a reload or a link keeps it. A wide workbench shows it at
 * once, even when the URL named it already and the person had closed it.
 * Outside the workbench it opens the workbench with nothing chosen.
 */
export function openPanelHere(router: AnyRouter, panel: DockablePanel): void {
  const api = useDockApi.getState().api;
  if (api) showPanel(api, panel);
  const inWorkbench = router.state.matches.some((match) => match.routeId === workbenchRouteId);
  void router.navigate(
    inWorkbench
      ? { to: ".", search: (prev: Record<string, unknown>) => ({ ...prev, panel }) }
      : { to: "/", search: { panel } },
  );
}
