// What a new View in a Page's text starts from, a list at a time: a Database, or a new
// one inside this Page, and then one of its Views. From there on the two are separate. A
// button for new rows needs the first of the lists alone. A Custom block is picked from a
// list of its own, and a website by its address.

import {
  fold,
  insideOf,
  type DatabaseSetup,
  type Page,
  type View,
  type Workspace,
} from "@loom/contract";
import { viewsOf } from "@loom/databases";
import { addressInCode, embedAddress, typedAddress } from "@loom/pages";
import type { QueryClient } from "@tanstack/react-query";
import { databaseQuery } from "../databases/database-query.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { pagesToLink, whyNoNewPage } from "./linked-pages.ts";
import { makePage, pagesQuery } from "./pages-query.ts";

/** Which of the lists. */
export type ViewStep =
  /** `puts` is what is put in once one is picked: a View of it, or a button for new rows in it. */
  | { is: "databases"; puts: "view" | "newRow" }
  | { is: "views"; of: string }
  | { is: "blocks" }
  /** The address of a website is typed or pasted. */
  | { is: "website" };

export type ViewChoice =
  | { kind: "database"; id: string; page: Page }
  /** Makes a Database with this title; `withheld` says why it can't. */
  | { kind: "new-database"; id: "new-database"; title: string; withheld: string | null }
  | { kind: "view"; id: string; view: View }
  /** A Custom block of this Project. */
  | { kind: "custom-block"; id: string; page: Page }
  | { kind: "website"; id: "website"; address: string };

/** The website these words are the address of; without one `why`, as `pages.embed` says it. */
export function websiteTyped(
  words: string,
): { address: string } | { address: null; why: "example" | "wrong" | "unencrypted" | "inLoom" } {
  const typed = typedAddress(addressInCode(words));
  const address = embedAddress(typed);
  if (typed && new URL(typed).host === globalThis.location.host) {
    return { address: null, why: "inLoom" };
  }
  if (address !== null) return { address };
  if (typed?.startsWith("http:")) return { address: null, why: "unencrypted" };
  // One word may be an address yet.
  return { address: null, why: /\S\s/.test(words) ? "wrong" : "example" };
}

/** What a list has for these words. Null while the Database's Views aren't known yet. */
export function viewChoices(
  known: {
    pages: readonly Page[];
    workspaces: readonly Workspace[];
    /** The setup of the Database whose Views are listed. */
    setup: DatabaseSetup | undefined;
  },
  { pageId, step, words }: { pageId: string; step: ViewStep; words: string },
): ViewChoice[] | null {
  if (step.is === "website") {
    const { address } = websiteTyped(words);
    return address === null ? [] : [{ kind: "website", id: "website", address }];
  }
  if (step.is === "views") {
    if (!known.setup) return null;
    const asked = fold(words.trim());
    return viewsOf(known.setup)
      .filter(({ name }) => fold(name).includes(asked))
      .map((view) => ({ kind: "view", id: view.id, view }));
  }
  const here = known.pages.find(({ id }) => id === pageId);
  const among = (pages: readonly Page[]) =>
    pagesToLink(pages, words, {
      projectId: here?.projectId,
      template: here?.template,
      most: Infinity,
    });
  if (step.is === "blocks") {
    const blocks = known.pages.filter(
      ({ block, projectId }) => block && projectId === here?.projectId,
    );
    return among(blocks).map((page) => ({ kind: "custom-block", id: page.id, page }));
  }
  return [
    ...among(known.pages.filter(({ database }) => database)).map(
      (page) => ({ kind: "database", id: page.id, page }) as const,
    ),
    {
      kind: "new-database",
      id: "new-database",
      title: words.trim(),
      withheld: whyNoNewPage(known.workspaces, here),
    },
  ];
}

/** The Databases as the editor's own code asks for them, as they are at that moment. */
export interface DatabasesAround {
  choices: (step: ViewStep, words: string) => ViewChoice[] | null;
  /** How a Database is set up, if this window knows it already. */
  setupNow: (databaseId: string) => DatabaseSetup | undefined;
  /** The same once it is known. */
  setupOf: (databaseId: string) => Promise<DatabaseSetup>;
  /** Makes a Database inside this Page; null when that failed, which the person was told. */
  make: (title: string) => Promise<Page | null>;
}

export function databasesAround(queryClient: QueryClient, pageId: string): DatabasesAround {
  const pages = () => queryClient.getQueryData(pagesQuery.queryKey) ?? [];
  const setupNow = (id: string) => queryClient.getQueryData(databaseQuery(id).queryKey)?.setup;
  return {
    choices: (step, words) =>
      viewChoices(
        {
          pages: pages(),
          workspaces: queryClient.getQueryData(workspacesQuery.queryKey) ?? [],
          setup: step.is === "views" ? setupNow(step.of) : undefined,
        },
        { pageId, step, words },
      ),
    setupNow,
    setupOf: async (id) => (await queryClient.ensureQueryData(databaseQuery(id))).setup,
    make: async (title) => {
      const here = pages().find(({ id }) => id === pageId);
      return here ? makePage(queryClient, insideOf(here), { title, database: true }) : null;
    },
  };
}
