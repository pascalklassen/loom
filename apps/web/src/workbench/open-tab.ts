// Opening a tab is a navigation: the address of Code names it, and the
// workbench opens what it names. So is showing Files, Changes or Search from
// elsewhere; a wide workbench then takes them into its right sidebar.

import type { AnyRouter } from "@tanstack/react-router";
import { chatBeside } from "../chats/chat-beside.ts";
import { focusSearchField } from "../files/code-search-store.ts";
import { checkoutHere } from "../shell/here.ts";
import { codeLink } from "../shell/links.ts";
import type { CodeSearch } from "../search.ts";
import { leaveChat } from "./ask-claude.ts";
import { useDockApi } from "./dock-api.ts";
import { focusRightSidebar, useRightSidebar, type SideSection } from "./right-sidebar-store.ts";

/**
 * Opens a tab (`file:src/app.ts`) in the Code of the checkout the person is at. A
 * chat beside the code stays there; on a phone it makes way for the file.
 */
export function openTab(router: AnyRouter, tab: string): void {
  const checkout = checkoutHere(router);
  const { chat }: CodeSearch = useDockApi.getState().api ? router.state.location.search : {};
  if (checkout) void router.navigate(codeLink(checkout, { tab, chat }));
}

/**
 * Shows Files, Changes or Search in the Code of the checkout the person is at: in the
 * right sidebar with the keyboard on it when a wide workbench shows, else at
 * the address that names them. Search takes the caret into its field. A chat in
 * the sidebar's place closes.
 */
export function openSectionHere(router: AnyRouter, section: SideSection): void {
  if (useDockApi.getState().api) {
    useRightSidebar.getState().show(section);
    void leaveChat(router).then(section === "search" ? focusSearchField : focusRightSidebar);
    return;
  }
  const checkout = checkoutHere(router);
  if (!checkout) return;
  void router.navigate(codeLink(checkout, { panel: section }));
  if (section === "search") focusSearchField();
}

/** Hides the right sidebar, or brings it back: from under a chat in its place, too. */
export function toggleRightSidebar(router: AnyRouter): void {
  const { hidden, setHidden } = useRightSidebar.getState();
  setHidden(!hidden && chatBeside(router) === undefined);
  void leaveChat(router);
}
