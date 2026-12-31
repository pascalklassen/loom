// What the text of a Page needs to know of what is around it: what a link shows, and
// what "@" offers. What a link leads to is in linked.ts.

import {
  fold,
  insideOf,
  linkedFile,
  matchName,
  pagesInReachOf,
  searchWords,
  workspaceStateFacts,
  type Day,
  type FileTree,
  type LinkedFile,
  type LinkTarget,
  type Page,
  type Session,
  type Workspace,
  type LinesSaid,
} from "@loom/contract";
import { datesFor, type DateChoice } from "@loom/databases";
import { t } from "@loom/language";
import type { NameOf } from "@loom/pages";
import type { QueryClient } from "@tanstack/react-query";
import type { AnyRouter } from "@tanstack/react-router";
import { todayQuery } from "../databases/database-query.ts";
import { fileNowQuery } from "../files/file-now-query.ts";
import { checkoutOf, fileTreeKey } from "../files/files-query.ts";
import {
  addressOfLinked,
  checkoutOfFile,
  checkoutOfPage,
  linkableNow,
  linkedOf,
  nameOfLinked,
  type Linkable,
} from "./linked.ts";
import { makePage, openAtTitle } from "./pages-query.ts";

// ---------------------------------------------------------------- what "@" lists

export type LinkChoice =
  | { kind: "page"; id: string; page: Page }
  | { kind: "workspace"; id: string; workspace: Workspace }
  | { kind: "chat"; id: string; chat: Session }
  /** A file of the Page's own Project; `id` is one a list's option can have. */
  | { kind: "file"; id: string; projectId: string; path: string }
  /** A Date for the text itself, with a reminder or without. */
  | { kind: "date"; id: string; date: DateChoice }
  /** Makes a Page with this title inside the one that is written in; `withheld` says why it can't. */
  | { kind: "new"; id: "new"; title: string; withheld: string | null };

/** More of them are found by typing on. */
const mostPages = 6;
/** Workspaces, chats and files after them, all together. */
const mostOthers = 3;

/** A sign that ends a sentence or a part of one. */
export const sentenceSign = /[.,;:!?…)]/;

/** What one of the things that "@" may offer is found by. */
interface Findable {
  name: string;
  /** Words may be in here too, as long as one is in the name: a file's folder. */
  within: string | null;
  /** Null for a chat across all Projects. */
  projectId: string | null;
  /** Among those that match alike, more of it comes first. */
  weight: number;
}

/**
 * The things with these words in their name, the best first: those of this Project,
 * then those that start with the words. A slip is forgiven after all that are right.
 */
function matching<Thing>(
  things: readonly Thing[],
  words: string,
  projectId: string | null | undefined,
  findableBy: (thing: Thing) => Findable,
): { thing: Thing; slipped: boolean }[] {
  const typed = searchWords(words);
  const start = fold(words).trim();
  return things
    .flatMap((thing) => {
      const { name, within, projectId: own, weight } = findableBy(thing);
      const match = typed.length === 0 ? "name" : matchName({ name, project: within }, typed);
      if (match === null) return [];
      const slipped = match === "typo";
      const starts = fold(name).trim().startsWith(start);
      return [
        {
          thing,
          slipped,
          by: [Number(slipped), Number(own !== projectId), Number(!starts), -weight],
        },
      ];
    })
    .toSorted((a, b) => {
      const differs = a.by.findIndex((each, index) => each !== b.by[index]);
      return differs === -1 ? 0 : a.by[differs]! - b.by[differs]!;
    });
}

/**
 * Pages by their name, the newest first. Those without one can't be told apart, so they
 * aren't there; nor are Templates, but for what is in the one that is written in.
 */
export const pagesToLink = (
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
): Page[] =>
  matching(
    pagesInReachOf({ template }, pages).filter(
      ({ id, title }) => id !== except && title.trim() !== "",
    ),
    words,
    projectId,
    (page) => ({
      name: page.title,
      within: null,
      projectId: page.projectId,
      weight: page.updatedAt,
    }),
  )
    .slice(0, most)
    .map(({ thing }) => thing);

const byAge = ({ title, projectId, updatedAt }: Workspace | Session): Findable => ({
  name: title,
  within: null,
  projectId,
  weight: updatedAt,
});

/**
 * Workspaces, chats and files by their name, a few of them: the best of each kind
 * before the second best of any, and all that are right before one with a slip.
 */
function othersToLink(
  { workspaces = [], sessions = [], projects = [] }: Linkable,
  files: readonly string[],
  words: string,
  projectId: string | undefined,
): LinkChoice[] {
  if (searchWords(words).length === 0) return [];
  /** Not in the Trash. */
  const isThere = ({ projectId: own }: { projectId: string | null }) =>
    own === null || projects.some(({ id }) => id === own);
  // A Workspace is its current chat: one of the two is enough, by the Workspace's name.
  const current = new Set(workspaces.map(({ sessionId }) => sessionId));
  // A path is typed as a whole; else some of the words may name its folders.
  const byPath = (path: string): Findable => {
    const slash = path.lastIndexOf("/");
    return {
      name: words.includes("/") ? path : path.slice(slash + 1),
      within: words.includes("/") ? null : path.slice(0, Math.max(slash, 0)),
      projectId: projectId!,
      weight: -path.length,
    };
  };
  const kinds: { choice: LinkChoice; slipped: boolean }[][] = [
    matching(workspaces.filter(isThere), words, projectId, byAge).map(
      ({ thing, slipped }) =>
        ({ slipped, choice: { kind: "workspace", id: thing.id, workspace: thing } }) as const,
    ),
    matching(
      sessions.filter((chat) => isThere(chat) && !current.has(chat.id)),
      words,
      projectId,
      byAge,
    ).map(
      ({ thing, slipped }) =>
        ({ slipped, choice: { kind: "chat", id: thing.id, chat: thing } }) as const,
    ),
    matching(projectId === undefined ? [] : files, words, projectId, byPath)
      // With such a sign the words are a sentence or a whole name, and neither is a slip.
      .filter(({ slipped }) => !slipped || !sentenceSign.test(words))
      // A name that no link can hold, as that of macOS's "Icon\r".
      .filter(({ thing }) => linkedFile.safeParse(thing).success)
      .slice(0, mostOthers)
      .map(({ thing: path, slipped }) => {
        const id = `file-${encodeURIComponent(path)}`;
        return { slipped, choice: { kind: "file", id, projectId: projectId!, path } } as const;
      }),
  ];
  const inTurn = kinds
    .flatMap((kind) => kind.map((each, at) => ({ ...each, at })))
    .toSorted((a, b) => Number(a.slipped) - Number(b.slipped) || a.at - b.at)
    .slice(0, mostOthers);
  const taken = new Set(inTurn.map(({ choice }) => choice));
  return kinds.flat().flatMap(({ choice }) => (taken.has(choice) ? [choice] : []));
}

/** Why a new Page can't go into this one now, or null. */
export function whyNoNewPage(
  workspaces: readonly Workspace[],
  inside: Pick<Page, "workspaceId"> | undefined,
): string | null {
  const workspace = workspaces.find(({ id }) => id === inside?.workspaceId);
  const closed = workspace !== undefined && workspaceStateFacts[workspace.state].ended;
  return closed ? t("pages.menu.workspaceClosed") : null;
}

/** The last answer and what it was for: the editor and its list ask the same at each letter. */
let last: { asked: readonly unknown[]; choices: readonly LinkChoice[] } | null = null;

/** What "@" offers in this Page for these words. `files` are those of its Project. */
export function linkChoices(
  linkable: Linkable,
  files: readonly string[] | undefined,
  pageId: string,
  words: string,
  today: Day | undefined,
): readonly LinkChoice[] {
  const { pages, workspaces, sessions, projects } = linkable;
  const asked = [pages, workspaces, sessions, projects, files, pageId, words, today];
  if (!last || asked.some((each, index) => each !== last!.asked[index])) {
    last = { asked, choices: choicesFor(linkable, files ?? [], pageId, words, today) };
  }
  return last.choices;
}

function choicesFor(
  linkable: Linkable,
  files: readonly string[],
  pageId: string,
  words: string,
  today: Day | undefined,
): LinkChoice[] {
  const { pages = [], workspaces = [] } = linkable;
  const here = pages.find(({ id }) => id === pageId);
  const dates = (today === undefined ? [] : datesFor(words, today)).map(
    (date) => ({ kind: "date", id: `date-${encodeURIComponent(date.value)}`, date }) as const,
  );
  return [
    ...dates.filter(({ date }) => date.isSaid),
    ...pagesToLink(pages, words, {
      projectId: here?.projectId,
      except: pageId,
      template: here?.template,
    }).map((page) => ({ kind: "page", id: page.id, page }) as const),
    ...othersToLink(linkable, files, words, here?.projectId),
    ...dates.filter(({ date }) => !date.isSaid),
    {
      kind: "new",
      id: "new",
      title: words.trim(),
      withheld: whyNoNewPage(workspaces, here),
    },
  ];
}

/** Where a choice leads that is there already. */
export function targetOf(choice: Exclude<LinkChoice, { kind: "new" | "date" }>): LinkTarget {
  if (choice.kind !== "file") return { kind: choice.kind, id: choice.id };
  const { projectId, path } = choice;
  return { kind: "file", projectId, path, lines: null };
}

// ---------------------------------------------------------------- for the editor

/** What is around a Page as the editor's own code asks for it, as it is at that moment. */
export interface PagesAround {
  nameOf: NameOf;
  /** What the lines say now that a link leads to, or null when that can't be known. */
  wordsOf: (to: LinkedFile) => Promise<LinesSaid | null>;
  /** Its address for other programs, of a file that of the copy this Page is about. `words` as in `NameOf`. */
  addressOf: NameOf;
  /** Whether Loom has it, in the Trash too. */
  has: (to: LinkTarget) => boolean;
  choices: (words: string) => readonly LinkChoice[];
  /** Undefined until it is known. */
  today: () => Day | undefined;
  /** Makes a Page inside this one; null when that failed, which the person was told. */
  make: (title: string) => Promise<Page | null>;
  /** The same without a title, for `openNew`: nothing was typed that could be lost. */
  makeEmpty: () => Promise<Page | null>;
  /** Opens a Page that was just made, at its title. */
  openNew: (page: Page) => void;
  /** Why no Page can be made inside this one now, or null. */
  whyNoPage: () => string | null;
}

/** What is known of what a text links to; all that one that is only read needs. */
export function pagesLinked(
  queryClient: QueryClient,
  router: AnyRouter,
  pageId: string | null,
): Pick<PagesAround, "nameOf" | "addressOf" | "has"> {
  const linked = (to: LinkTarget, words?: LinesSaid | null) =>
    linkedOf(to, linkableNow(queryClient, words ?? null), pageId);
  return {
    nameOf: (to, words) => nameOfLinked(to, linkableNow(queryClient, words ?? null), pageId),
    addressOf: (to, words) => addressOfLinked(router, to, linked(to, words)),
    has: (to) => linked(to).isThere,
  };
}

export function pagesAround(
  queryClient: QueryClient,
  router: AnyRouter,
  pageId: string,
): PagesAround {
  const pageHere = () => linkableNow(queryClient).pages?.find(({ id }) => id === pageId);
  const today = () => queryClient.getQueryData(todayQuery.queryKey);
  return {
    ...pagesLinked(queryClient, router, pageId),
    wordsOf: async (to) => {
      const checkout = checkoutOfFile(to.projectId, pageId, linkableNow(queryClient));
      const file = await queryClient.fetchQuery(fileNowQuery(to, null, checkout));
      return file.state === "there" ? file.words : null;
    },
    choices: (words) => {
      const linkable = linkableNow(queryClient);
      const place = checkoutOfPage(pageId, linkable);
      const checkout = place && checkoutOf(place);
      const files = checkout && queryClient.getQueryData<FileTree>(fileTreeKey(checkout));
      return linkChoices(linkable, files?.paths, pageId, words, today());
    },
    today,
    make: async (title) => {
      const here = pageHere();
      const left = t("pages.failed.typedStays");
      return here ? makePage(queryClient, insideOf(here), { title }, left) : null;
    },
    makeEmpty: async () => {
      const here = pageHere();
      return here ? makePage(queryClient, insideOf(here)) : null;
    },
    openNew: (page) => void openAtTitle(router, page),
    whyNoPage: () => whyNoNewPage(linkableNow(queryClient).workspaces ?? [], pageHere()),
  };
}
