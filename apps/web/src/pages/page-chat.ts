// The chat beside a Page: which one shows is in the Page's address (`?chat=`), so
// Back, a reload and a link work on it as on any place. Ask Claude opens it with the
// Page on its message box, which mentions it, and the words or blocks it was asked about.

import { hasRepository, pageTitle, workspaceStateFacts, type Page } from "@loom/contract";
import { touchSized } from "@loom/ui/lib/touch";
import { useQuery } from "@tanstack/react-query";
import { useRouter, type AnyRouter } from "@tanstack/react-router";
import { createContext } from "react";
import { useComposerStore } from "../chats/composer-store.ts";
import type { ContextChip } from "../chats/context-chips.ts";
import { checkoutsChat, composerKeyOf, newChat } from "../chats/last-chat.ts";
import { useProjects } from "../projects/projects-query.ts";
import type { PageSearch } from "../search.ts";
import { pageChatLink, pageLink, type Checkout } from "../shell/links.ts";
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
 * Asks Claude about the Page around: null where no chat can be. What offers it (the bar
 * over selected words, a block's menu, an empty Page) isn't there then.
 */
export const AskClaude = createContext<PageChat["ask"] | null>(null);

/** The chat beside a Page; null for one in a Project without a repository, which has no chats. */
export function usePageChat(page: Page): PageChat | null {
  const router = useRouter();
  const project = useProjects()?.find(({ id }) => id === page.projectId);
  const workspace = useQuery(workspacesQuery).data?.find(({ id }) => id === page.workspaceId);
  if (!project || !hasRepository(project)) return null;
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
    if (shownIn(router) === chat && !touchSized()) composer.askForFocus(key);
    showChat(router, page, chat);
  };
  return {
    checkout,
    ask: (words) => askIn(shownIn(router) ?? checkoutsChat(router, checkout) ?? newChat, words),
    askInNew: () => askIn(newChat),
    show: (chat) => showChat(router, page, chat),
    close: () => {
      // Back, where that only undoes its opening.
      if (router.state.location.state.openedChat) router.history.back();
      else void router.navigate({ ...pageLink(page), replace: true });
    },
  };
}

const shownIn = (router: AnyRouter): string | undefined =>
  (router.state.location.search as PageSearch).chat;

/** A step Back can undo, unless a chat shows there already. */
function showChat(router: AnyRouter, page: Page, chat: string): void {
  const replace = shownIn(router) !== undefined;
  void router.navigate({
    ...pageChatLink(page, chat),
    replace,
    state: replace ? true : { openedChat: true },
  });
}
