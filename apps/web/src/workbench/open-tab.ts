// Opening a tab, or a panel of the left area, is a navigation: the address of
// Code names them, and the workbench opens what it names. The tab is then what
// the person looks at: a phone's column shows it in place of the panel the
// address named, so opening one drops the panel.

import type { AnyRouter } from "@tanstack/react-router";
import { checkoutHere } from "../shell/here.ts";
import { codeLink } from "../shell/links.ts";
import { openPanel, type LeftPanel } from "./dock.ts";
import { useDockApi } from "./dock-api.ts";

/** Opens a tab (`file:src/app.ts`) in the Code of the checkout the person is at. */
export function openTab(router: AnyRouter, tab: string): void {
  const checkout = checkoutHere(router);
  if (checkout) void router.navigate(codeLink(checkout, { tab }));
}

/**
 * Shows Files or Changes in the Code of the checkout the person is at, and
 * names it in the address, so a reload or a link keeps it. A wide workbench
 * shows it at once, even when the address named it already and the person had
 * hidden it.
 */
export function openPanelHere(router: AnyRouter, panel: LeftPanel): void {
  const checkout = checkoutHere(router);
  if (!checkout) return;
  const api = useDockApi.getState().api;
  if (api) openPanel(api, { kind: panel });
  const tab = (router.state.location.search as { tab?: string }).tab;
  void router.navigate(codeLink(checkout, { ...(tab ? { tab } : {}), panel }));
}
