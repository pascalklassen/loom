// Search over everything in Loom: names from the lists of what there is, texts
// from the index (search-index.ts). What matches and in which order is the
// contract's (search-match.ts, search-order.ts), so a window marks the same words.

import {
  entriesFound,
  excerptOf,
  findThings,
  pageTitle,
  passageIn,
  resultsAtOnce,
  searchWords,
  textKeys,
  thingsToFind,
  type Findable,
  type FoundThing,
  type Page,
  type Project,
  type SearchedFrom,
  type SearchResult,
  type SearchResults,
  type Session,
  type TrashEntry,
  type Workspace,
} from "@loom/contract";
import { pageText } from "@loom/pages";
import { valuesToFind } from "../databases/database-table.ts";
import type { Database } from "../db/database.ts";
import { readable, SearchIndex, type IsNamed } from "./search-index.ts";

export interface SearchOptions {
  db: Database;
  projects: () => readonly Project[];
  workspaces: () => readonly Workspace[];
  sessions: () => readonly Session[];
  pages: () => readonly Page[];
  trash: () => readonly TrashEntry[];
}

export class Search {
  readonly #db: Database;
  readonly #has: SearchOptions;
  readonly #index: SearchIndex;

  constructor(options: SearchOptions) {
    this.#db = options.db;
    this.#has = options;
    this.#index = new SearchIndex(options.db);
  }

  /** The results after the first `after`, as many as show at once. */
  find(typed: string, { after, ...from }: SearchedFrom & { after: number }): SearchResults {
    const words = searchWords(typed);
    const { projects, workspaces, sessions, pages, trash } = this.#has;
    const has = { projects: projects(), workspaces: workspaces(), sessions: sessions() };
    const things = thingsToFind({ ...has, pages: pages() });
    const found = findThings(things, words, this.#index, from);
    return {
      results: found.slice(after, after + resultsAtOnce).map((each) => this.#shown(each, words)),
      more: found.length > after + resultsAtOnce,
      inTrash: entriesFound(trash(), has, words, this.#index),
    };
  }

  /**
   * Those of a few Pages that hold every word, the best match first, as `find`
   * has them. For one found by its text, `passage` says the words around it. A
   * link in them says something only if it leads to one of `linked`.
   */
  findPages(
    typed: string,
    among: readonly Page[],
    linked: ReadonlyMap<string, Page>,
  ): { page: Page; passage: () => string | null }[] {
    const words = searchWords(typed);
    const byId = new Map(among.map((page) => [page.id, page]));
    const things = thingsToFind({
      projects: this.#has.projects(),
      workspaces: this.#has.workspaces(),
      sessions: [],
      pages: among,
    }).filter(({ kind }) => kind === "page");
    const isNamed = (id: string) => linked.has(id);
    const texts = this.#index.naming(isNamed);
    return findThings(things, words, texts, { projectId: null, recent: [] }).map((each) => ({
      page: byId.get(each.thing.id)!,
      passage: () => this.#shown(each, words, isNamed).passage,
    }));
  }

  /** Indexes what the index hasn't seen yet; see `SearchIndex.catchUp`. */
  catchUp(): Promise<void> {
    return this.#index.catchUp();
  }

  stop(): void {
    this.#index.stop();
  }

  #shown(
    { thing, by }: FoundThing<Findable>,
    words: readonly string[],
    isNamed: IsNamed = () => true,
  ): SearchResult {
    const { kind, id, closed, textKey = "" } = thing;
    const texts =
      by !== "text"
        ? []
        : kind === "page"
          ? this.#pageTexts(id, isNamed)
          : this.#index.saidIn(textKey.slice(textKeys.chat("").length), words);
    const passage = passageIn(texts, words);
    return { kind, id, by, closed, passage: passage && excerptOf(passage) };
  }

  #pageTexts(pageId: string, isNamed: IsNamed): string[] {
    const row = this.#db.get<{ doc: string }>("SELECT doc FROM pages WHERE id = ?", pageId);
    const doc = row && readable(row.doc);
    const values = valuesToFind(this.#db, pageId, { typed: false });
    // One deleted for good has no name any more.
    const nameOf = (id: string) => {
      if (!isNamed(id)) return "";
      const linked = this.#db.get<{ title: string }>("SELECT title FROM pages WHERE id = ?", id);
      return linked ? pageTitle(linked) : "";
    };
    return [...(doc ? [pageText(doc, nameOf)] : []), ...values];
  }
}
