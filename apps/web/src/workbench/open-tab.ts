// Opening a tab is a navigation: the address of Code names it, and the
// workbench opens what it names. So is showing Files or Changes from elsewhere;
// a wide workbench then takes them into its right sidebar.

import type { AnyRouter } from "@tanstack/react-router";
import { checkoutHere } from "../shell/here.ts";
import { codeLink } from "../shell/links.ts";
import { useDockApi } from "./dock-api.ts";
import { focusRightSidebar, useRightSidebar, type SideSection } from "./right-sidebar-store.ts";

/** Opens a tab (`file:src/app.ts`) in the Code of the checkout the person is at. */
export function openTab(router: AnyRouter, tab: string): void {
  const checkout = checkoutHere(router);
  if (checkout) void router.navigate(codeLink(checkout, { tab }));
}

/**
 * Shows Files or Changes in the Code of the checkout the person is at: in the
 * right sidebar with the keyboard on it when a wide workbench shows, else at
 * the address that names them.
 */
export function openSectionHere(router: AnyRouter, section: SideSection): void {
  if (useDockApi.getState().api) {
    useRightSidebar.getState().show(section);
    focusRightSidebar();
    return;
  }
  const checkout = checkoutHere(router);
  if (checkout) void router.navigate(codeLink(checkout, { panel: section }));
}
