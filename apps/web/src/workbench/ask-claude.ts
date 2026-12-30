// The chat beside the code (../chats/chat-beside.ts). Ask Claude opens it with the open
// file, or the lines selected in it, on its message box.

import type { AnyRouter } from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import {
  askBeside,
  chatBeside,
  closeBeside,
  showBeside,
  type WithChat,
} from "../chats/chat-beside.ts";
import type { ContextChip } from "../chats/context-chips.ts";
import { tabChipOf } from "../chats/context-drop.ts";
import { checkoutsChat, newChat } from "../chats/last-chat.ts";
import { editorStatusOf } from "../code/editor-status.ts";
import { checkoutOf, fileModelPath } from "../files/files-query.ts";
import type { CodeSearch } from "../search.ts";
import { checkoutHere } from "../shell/here.ts";
import { codeLink, type Checkout } from "../shell/links.ts";
import { editsFile, tabParams } from "./panel-kinds.ts";

const searchOf = (router: AnyRouter): CodeSearch => router.state.location.search;

const codeWithChat =
  (router: AnyRouter, checkout: Checkout): WithChat =>
  (chat) =>
    codeLink(checkout, { ...searchOf(router), chat });

/** Shows a chat beside the code. */
export function showChat(router: AnyRouter, chat: string): void {
  const checkout = checkoutHere(router);
  if (checkout) showBeside(router, codeWithChat(router, checkout), chat);
}

/** Closes the chat beside the code. */
export function closeChat(router: AnyRouter): void {
  const checkout = checkoutHere(router);
  if (checkout) closeBeside(router, codeWithChat(router, checkout));
}

/** Takes the chat out of the address, where the person goes on to something else. */
export async function leaveChat(router: AnyRouter): Promise<void> {
  const checkout = checkoutHere(router);
  if (!checkout || chatBeside(router) === undefined) return;
  await router.navigate({ ...codeWithChat(router, checkout)(undefined), replace: true });
}

/** Opens the checkout's chat beside the code, about what the person looks at there. */
export function askClaude(router: AnyRouter): void {
  const checkout = checkoutHere(router);
  if (!checkout) return;
  // Asked again, it goes on in the one that shows, whichever the person turned to.
  askIn(router, checkout, chatBeside(router) ?? checkoutsChat(router, checkout) ?? newChat);
}

/** Turns the chat beside the code to another one, or to a `newChat`, about the same. */
export function turnToChat(router: AnyRouter, chat: string): void {
  const checkout = checkoutHere(router);
  if (checkout) askIn(router, checkout, chat);
}

function askIn(router: AnyRouter, checkout: Checkout, chat: string): void {
  const chip = shownChip(router.options.context.queryClient, checkout, searchOf(router).tab);
  askBeside(router, codeWithChat(router, checkout), checkout, chat, chip ? [chip] : []);
}

/** The lines selected in the open file, or else the file, or the change a diff shows. */
function shownChip(
  queryClient: QueryClient,
  { projectId, workspaceId = null }: Checkout,
  tab: string | undefined,
): ContextChip | null {
  const params = tab ? tabParams(tab) : undefined;
  if (!params) return null;
  const files = checkoutOf({ projectId, workspaceId });
  if (files && params.path && editsFile(params.kind)) {
    const lines = editorStatusOf(fileModelPath(files, params.path))?.lines;
    if (lines) return { kind: "lines", path: params.path, ...lines };
  }
  return tabChipOf(params, queryClient, workspaceId);
}
