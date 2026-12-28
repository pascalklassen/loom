// The chat beside the code: which one shows is in Code's address (`?chat=`), so
// Back, a reload and a link work on it as on any place. Ask Claude opens it with
// the open file, or the lines selected in it, on its message box.

import type { AnyRouter } from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import {
  newChatComposerKey,
  newWorkspaceChatKey,
  useComposerStore,
} from "../chats/composer-store.ts";
import type { ContextChip } from "../chats/context-chips.ts";
import { tabChipOf } from "../chats/context-drop.ts";
import { checkoutsChat, newChat } from "../chats/last-chat.ts";
import { editorStatusOf } from "../code/editor-status.ts";
import { checkoutOf, fileModelPath } from "../files/files-query.ts";
import type { CodeSearch } from "../search.ts";
import { checkoutHere } from "../shell/here.ts";
import { codeLink, type Checkout } from "../shell/links.ts";
import { editsFile, tabParams } from "./panel-kinds.ts";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** This step only opened the chat beside the code: closing it goes one back. */
    openedChat?: boolean;
  }
}

const searchOf = (router: AnyRouter): CodeSearch => router.state.location.search;

/** Whether a chat shows beside the code. */
export const chatIsBeside = (router: AnyRouter): boolean => searchOf(router).chat !== undefined;

/** Shows a chat beside the code: a step Back can undo, unless a chat shows there already. */
export function showChat(router: AnyRouter, chat: string): void {
  const checkout = checkoutHere(router);
  if (!checkout) return;
  const search = { ...searchOf(router), chat };
  const replace = chatIsBeside(router);
  void router.navigate({
    ...codeLink(checkout, search),
    replace,
    state: replace ? true : { openedChat: true },
  });
}

/** Closes the chat beside the code: Back, where that only undoes its opening. */
export function closeChat(router: AnyRouter): void {
  if (router.state.location.state.openedChat) router.history.back();
  else void leaveChat(router);
}

/** Takes the chat out of the address, where the person goes on to something else. */
export async function leaveChat(router: AnyRouter): Promise<void> {
  const checkout = checkoutHere(router);
  if (!checkout || !chatIsBeside(router)) return;
  await router.navigate({
    ...codeLink(checkout, { ...searchOf(router), chat: undefined }),
    replace: true,
  });
}

/** Opens the checkout's chat beside the code, about what the person looks at there. */
export function askClaude(router: AnyRouter): void {
  const checkout = checkoutHere(router);
  if (checkout) askIn(router, checkout, checkoutsChat(router, checkout) ?? newChat);
}

/** Turns the chat beside the code to a new one, about the same. */
export function askInNewChat(router: AnyRouter): void {
  const checkout = checkoutHere(router);
  if (checkout) askIn(router, checkout, newChat);
}

function askIn(router: AnyRouter, checkout: Checkout, chat: string): void {
  const chip = shownChip(router.options.context.queryClient, checkout, searchOf(router).tab);
  useComposerStore.getState().offer(composerKeyOf(checkout, chat), chip);
  showChat(router, chat);
}

/** Whose message box a chat has. */
function composerKeyOf({ projectId, workspaceId }: Checkout, chat: string): string {
  if (chat !== newChat) return chat;
  return workspaceId ? newWorkspaceChatKey(workspaceId) : newChatComposerKey(projectId);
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
