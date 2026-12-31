// The chat beside a Page (../chats/chat-beside.ts). Ask Claude opens it with the Page on
// its message box, which mentions it, and the words or blocks it was asked about.

import { pageTitle, workspaceStateFacts, type Page } from "@loom/contract";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { createContext } from "react";
import { askBeside, chatBeside, closeBeside, showBeside } from "../chats/chat-beside.ts";
import { useComposerStore } from "../chats/composer-store.ts";
import { chipKey, type ContextChip } from "../chats/context-chips.ts";
import { newChat, pagesChat } from "../chats/last-chat.ts";
import type { Checkout } from "../shell/links.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { withBeside } from "./page-place.ts";

/** The longest a message may bring along; Claude can read the rest in the Page. */
const longest = 100_000;

export interface PageChat {
  /** Where the chats about the Page work. */
  checkout: Checkout;
  /**
   * Opens a chat beside the Page, about these words of it if there are any; or about
   * another Page it shows, as a Custom block, and words of that.
   */
  ask: (words?: string, shown?: Page) => void;
  /** Goes on in another chat, or a `newChat`, about the same. */
  turnTo: (chat: string) => void;
  show: (chat: string) => void;
  close: () => void;
}

/**
 * Asks Claude about the Page around: null where no Page is open, as in a story of the
 * text alone. What offers it (the bar over selected words, a block's menu, an empty
 * Page) isn't there then.
 */
export const AskClaude = createContext<PageChat["ask"] | null>(null);

/** The words of the Page that Ask Claude put on a message box, while they are still there. */
function wordsAskedAbout(page: Page): string | undefined {
  const { offered, chips } = useComposerStore.getState();
  const words = offered?.chips.find((chip) => chip.kind === "words" && chip.pageId === page.id);
  const there = words && chips[offered!.key]?.some((chip) => chipKey(chip) === chipKey(words));
  return there && words.kind === "words" ? words.words : undefined;
}

/** The chat beside a Page. */
export function usePageChat(page: Page): PageChat {
  const router = useRouter();
  const workspace = useQuery(workspacesQuery).data?.find(({ id }) => id === page.workspaceId);
  // Nothing more is said in a closed Workspace, so a chat of its Project's is asked.
  const closed = workspace && workspaceStateFacts[workspace.state].ended;
  const checkout: Checkout = {
    projectId: page.projectId,
    workspaceId: closed ? null : page.workspaceId,
  };
  const withChat = (chat: string | undefined) => withBeside(router, page, { chat });
  const askIn = (chat: string, words = "", shown?: Page) => {
    const about: ContextChip[] = [page, ...(shown ? [shown] : [])].map((each) => ({
      kind: "page",
      id: each.id,
      title: pageTitle(each),
    }));
    const some = words.trim().slice(0, longest);
    if (some) about.push({ kind: "words", pageId: (shown ?? page).id, words: some });
    askBeside(router, withChat, checkout, chat, about);
  };
  return {
    checkout,
    ask: (words, shown) =>
      askIn(chatBeside(router) ?? pagesChat(router, checkout) ?? newChat, words, shown),
    turnTo: (chat) => askIn(chat, wordsAskedAbout(page)),
    show: (chat) => showBeside(router, withChat, chat),
    close: () => closeBeside(router, withChat),
  };
}
