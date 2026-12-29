// A chat beside what it is about, a Page or the code: which one shows is in that place's
// address (`?chat=`), so Back, a reload and a link work on it as on any place. The place
// says which link shows it with a chat, and what the chat is about.

import type { AnyRouter, NavigateOptions } from "@tanstack/react-router";
import type { Checkout } from "../shell/links.ts";
import { useComposerStore } from "./composer-store.ts";
import type { ContextChip } from "./context-chips.ts";
import { composerKeyOf } from "./last-chat.ts";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** This step only opened the chat beside a place: closing it goes one back. */
    openedChat?: boolean;
  }
}

/** The place as it stands, with this chat beside it, or with none. */
export type WithChat = (chat: string | undefined) => NavigateOptions;

/** The chat that shows beside the place, if any. */
export const chatBeside = (router: AnyRouter): string | undefined =>
  (router.state.location.search as { chat?: string }).chat;

/** Shows a chat: a step Back can undo, unless one shows there already. */
export function showBeside(router: AnyRouter, withChat: WithChat, chat: string): void {
  const replace = chatBeside(router) !== undefined;
  void router.navigate({
    ...withChat(chat),
    replace,
    state: replace ? true : { openedChat: true },
  });
}

/** Closes it: Back, where that only undoes its opening. */
export function closeBeside(router: AnyRouter, withChat: WithChat): void {
  if (router.state.location.state.openedChat) router.history.back();
  else void router.navigate({ ...withChat(undefined), replace: true });
}

/** Shows a chat with `about` on its message box, which the person goes on in. */
export function askBeside(
  router: AnyRouter,
  withChat: WithChat,
  checkout: Checkout,
  chat: string,
  about: readonly ContextChip[],
): void {
  const composer = useComposerStore.getState();
  const key = composerKeyOf(checkout, chat);
  composer.offer(key, about);
  // One that opens takes the focus by itself.
  if (chatBeside(router) === chat) composer.askForFocus(key);
  showBeside(router, withChat, chat);
}
