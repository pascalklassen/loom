// The chat beside a Page: which one shows is in the Page's address (`?chat=`), so
// Back, a reload and a link work on it as on any place. Ask Claude opens it with the
// Page on its message box, which mentions it, and the words or blocks it was asked about.

import { pageTitle, workspaceStateFacts, type Page } from "@loom/contract";
import { useQuery } from "@tanstack/react-query";
import { useRouter, type AnyRouter } from "@tanstack/react-router";
import { createContext } from "react";
import { useComposerStore } from "../chats/composer-store.ts";
import type { ContextChip } from "../chats/context-chips.ts";
import { composerKeyOf, newChat, pagesChat } from "../chats/last-chat.ts";
import type { PageSearch } from "../search.ts";
import { pagePlaceLink, type Checkout } from "../shell/links.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";

/** The longest a message may bring along; Claude can read the rest in the Page. */
const longest = 100_000;

export interface PageChat {
  /** Where the chats about the Page work. */
  checkout: Checkout;
  /** Opens a chat beside the Page, about these words of it if there are any. */
  ask: (words?: string) => void;
  /** The same in a chat of its own. */
  askInNew: () => void;
  show: (chat: string) => void;
  close: () => void;
}

/**
 * Asks Claude about the Page around: null where no Page is open, as in a story of the
 * text alone. What offers it (the bar over selected words, a block's menu, an empty
 * Page) isn't there then.
 */
export const AskClaude = createContext<PageChat["ask"] | null>(null);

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
  const askIn = (chat: string, words = "") => {
    const about: ContextChip[] = [{ kind: "page", id: page.id, title: pageTitle(page) }];
    const some = words.trim().slice(0, longest);
    if (some) about.push({ kind: "words", pageId: page.id, words: some });
    const composer = useComposerStore.getState();
    const key = composerKeyOf(checkout, chat);
    composer.offer(key, about);
    // One that opens takes the focus by itself.
    if (shownIn(router) === chat) composer.askForFocus(key);
    showChat(router, page, chat);
  };
  return {
    checkout,
    ask: (words) => askIn(shownIn(router) ?? pagesChat(router, checkout) ?? newChat, words),
    askInNew: () => askIn(newChat),
    show: (chat) => showChat(router, page, chat),
    close: () => {
      // Back, where that only undoes its opening.
      if (router.state.location.state.openedChat) router.history.back();
      else void router.navigate({ ...withChat(router, page, undefined), replace: true });
    },
  };
}

const shownIn = (router: AnyRouter): string | undefined =>
  (router.state.location.search as PageSearch).chat;

/** The Page as it stands, a Database in its View, with this chat beside it: a Session's id, or `new`. */
const withChat = (router: AnyRouter, page: Page, chat: string | undefined) => {
  const { view }: PageSearch = router.state.location.search;
  return pagePlaceLink(page, { ...(chat ? { chat } : {}), ...(view ? { view } : {}) });
};

/** A step Back can undo, unless a chat shows there already. */
function showChat(router: AnyRouter, page: Page, chat: string): void {
  const replace = shownIn(router) !== undefined;
  void router.navigate({
    ...withChat(router, page, chat),
    replace,
    state: replace ? true : { openedChat: true },
  });
}
