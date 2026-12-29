// What the text of a Page needs to know of the other Pages: what a link to one
// shows, and which ones "@" offers.

import {
  fold,
  insideOf,
  matchName,
  pagesInReachOf,
  pageTitle,
  searchWords,
  workspaceStateFacts,
  type Page,
  type TrashEntry,
  type Workspace,
} from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { pageLink } from "../shell/links.ts";
import { trashQuery, useTrash } from "../trash/trash-query.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { makePage, pagesQuery, usePages } from "./pages-query.ts";

/** What a link leads to: a Page, one in the Trash, or one that was deleted for good. */
export interface LinkedPage {
  page: Page | undefined;
  deleted: boolean;
}

export function linkedPageOf(
  id: string,
  pages: readonly Page[] | undefined,
  trash: readonly TrashEntry[] | undefined,
): LinkedPage {
  const page = pages?.find((each) => each.id === id);
  if (page) return { page, deleted: false };
  const removed = trash?.flatMap((entry) => entry.pages).find((each) => each.id === id);
  // Until both lists are there, nothing says that it is gone.
  return { page: removed, deleted: pages !== undefined && trash !== undefined };
}

/** What a link shows; the name of one deleted for good is gone with it. */
export const linkName = ({ page }: LinkedPage): string => (page ? pageTitle(page) : "Deleted Page");

/** What links show now, for words that are drawn without the editor. */
export function useLinkNames(): (id: string) => string {
  const pages = usePages();
  const trash = useTrash();
  return (id) => {
    const linked = linkedPageOf(id, pages, trash);
    return linked.page || linked.deleted ? linkName(linked) : "…";
  };
}

/** A Page's address for other programs: this window's, which leads to the same Loom. */
export const pageAddress = (page: Pick<Page, "id">): string =>
  new URL(pageLink(page).to.replace("$pageId", page.id), window.location.href).href;

// ---------------------------------------------------------------- what "@" lists

export type LinkChoice =
  | { kind: "page"; id: string; page: Page }
  /** Makes a Page with this title inside the one that is written in; `withheld` says why it can't. */
  | { kind: "new"; id: "new"; title: string; withheld: string | null };

/** More of them are found by typing on. */
const mostPages = 6;

/**
 * The Pages with these words in their name, those of the same Project first and
 * among them the newest; a slip is forgiven after all that are right. Pages
 * without a name can't be told apart, so they aren't there; nor are Templates, but for
 * what is in the one that is written in.
 */
export function pagesToLink(
  pages: readonly Page[],
  words: string,
  {
    projectId,
    except,
    template,
    most = mostPages,
  }: {
    projectId: string | null | undefined;
    except?: string;
    /** The one that is written in, if it is one. */
    template?: string | undefined;
    most?: number;
  },
): Page[] {
  const typed = searchWords(words);
  const order = (page: Page): number[] | null => {
    const match =
      typed.length === 0 ? "name" : matchName({ name: page.title, project: null }, typed);
    if (match === null) return null;
    const starts = fold(page.title).trim().startsWith(fold(words).trim());
    return [
      Number(match === "typo"),
      Number(page.projectId !== projectId),
      Number(!starts),
      -page.updatedAt,
    ];
  };
  return pagesInReachOf({ template }, pages)
    .flatMap((page) => {
      const by = page.id === except || page.title.trim() === "" ? null : order(page);
      return by ? [{ page, by }] : [];
    })
    .toSorted((a, b) => {
      const differs = a.by.findIndex((each, index) => each !== b.by[index]);
      return differs === -1 ? 0 : a.by[differs]! - b.by[differs]!;
    })
    .slice(0, most)
    .map(({ page }) => page);
}

/** Why a new Page can't go into this one now, or null. */
export function whyNoNewPage(
  workspaces: readonly Workspace[],
  inside: Pick<Page, "workspaceId"> | undefined,
): string | null {
  const workspace = workspaces.find(({ id }) => id === inside?.workspaceId);
  const closed = workspace !== undefined && workspaceStateFacts[workspace.state].ended;
  return closed ? "Its Workspace is closed." : null;
}

export function linkChoices(
  { pages, workspaces }: { pages: readonly Page[]; workspaces: readonly Workspace[] },
  pageId: string,
  words: string,
): LinkChoice[] {
  const here = pages.find(({ id }) => id === pageId);
  return [
    ...pagesToLink(pages, words, {
      projectId: here?.projectId,
      except: pageId,
      template: here?.template,
    }).map((page) => ({ kind: "page", id: page.id, page }) as const),
    {
      kind: "new",
      id: "new",
      title: words.trim(),
      withheld: whyNoNewPage(workspaces, here),
    },
  ];
}

// ---------------------------------------------------------------- for the editor

/** The other Pages as the editor's own code asks for them, as they are at that moment. */
export interface PagesAround {
  nameOf: (id: string) => string;
  /** Whether Loom has it, in the Trash too. */
  isPage: (id: string) => boolean;
  choices: (words: string) => LinkChoice[];
  /** Makes a Page inside this one; null when that failed, which the person was told. */
  make: (title: string) => Promise<Page | null>;
}

/** What is known of the Pages a text links to; all that one that is only read needs. */
export function pagesLinked(queryClient: QueryClient): Pick<PagesAround, "nameOf" | "isPage"> {
  const linked = (id: string) =>
    linkedPageOf(
      id,
      queryClient.getQueryData(pagesQuery.queryKey) ?? [],
      queryClient.getQueryData(trashQuery.queryKey),
    );
  return {
    nameOf: (id) => linkName(linked(id)),
    isPage: (id) => linked(id).page !== undefined,
  };
}

export function pagesAround(queryClient: QueryClient, pageId: string): PagesAround {
  const pages = () => queryClient.getQueryData(pagesQuery.queryKey) ?? [];
  return {
    ...pagesLinked(queryClient),
    choices: (words) =>
      linkChoices(
        {
          pages: pages(),
          workspaces: queryClient.getQueryData(workspacesQuery.queryKey) ?? [],
        },
        pageId,
        words,
      ),
    make: async (title) => {
      const here = pages().find(({ id }) => id === pageId);
      const left = "What you typed is still there.";
      return here ? makePage(queryClient, insideOf(here), { title }, left) : null;
    },
  };
}
