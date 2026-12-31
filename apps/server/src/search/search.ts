// Search over everything in Loom: names from the lists of what there is, texts
// from the index (search-index.ts). What matches and in which order is the
// contract's (search-match.ts, search-order.ts), so a window marks the same words.

import {
  entriesFound,
  excerptOf,
  findThings,
  passageIn,
  resultsAtOnce,
  searchWords,
  textKeys,
  thingsToFind,
  type Findable,
  type FoundThing,
  type LinkTarget,
  type Page,
  type Project,
  type SearchedFrom,
  type SearchResult,
  type SearchResults,
  type Session,
  type TrashEntry,
  type Workspace,
} from "@loom/contract";
import { attachmentOf, pageText } from "@loom/pages";
import { filesOfRow, valuesToFind } from "../databases/database-table.ts";
import type { Database } from "../db/database.ts";
import { linkNameIn } from "../pages/link-names.ts";
import { forThePerson } from "../settings/for-the-person.ts";
import { readable, SearchIndex, type IsNamed } from "./search-index.ts";

interface SearchedText {
  text: string;
  /** The Page's PDF that says it. */
  file?: { id: string; name: string };
}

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
      results: forThePerson(this.#db, () =>
        found.slice(after, after + resultsAtOnce).map((each) => this.#shown(each, words)),
      ),
      more: found.length > after + resultsAtOnce,
      inTrash: entriesFound(trash(), has, words, this.#index),
    };
  }

  /**
   * Those of a few Pages that hold every word, the best match first, as `find`
   * has them. For one found by its text, `passage` says the words around it, and in
   * which PDF of the Page they are. A link in them says something only if `isNamed`
   * has a name for it.
   */
  findPages(
    typed: string,
    among: readonly Page[],
    isNamed: IsNamed,
  ): { page: Page; passage: () => string | null }[] {
    const words = searchWords(typed);
    const byId = new Map(among.map((page) => [page.id, page]));
    const has = { projects: this.#has.projects(), workspaces: this.#has.workspaces() };
    const things = thingsToFind(
      { ...has, sessions: [], pages: among },
      { withTemplates: true },
    ).filter(({ kind }) => kind === "page");
    const texts = this.#index.naming(isNamed);
    return findThings(things, words, texts, { projectId: null, recent: [] }).map((each) => ({
      page: byId.get(each.thing.id)!,
      passage: () => {
        const { passage, file } = this.#shown(each, words, isNamed);
        return passage && file ? `in ${file.name}: ${passage}` : passage;
      },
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
    const texts: SearchedText[] =
      by !== "text"
        ? []
        : kind === "page"
          ? this.#pageTexts(id, words, isNamed)
          : this.#index
              .saidIn(textKey.slice(textKeys.chat("").length), words)
              .map((text) => ({ text }));
    const passage = passageIn(
      texts.map(({ text }) => text),
      words,
    );
    const file = passage && texts[passage.text]!.file;
    return {
      kind,
      id,
      by,
      closed,
      passage: passage && excerptOf(passage),
      ...(file ? { file } : {}),
    };
  }

  /** What a Page says itself, what it holds as a row, and then what its PDFs say. */
  #pageTexts(pageId: string, words: readonly string[], isNamed: IsNamed): SearchedText[] {
    const row = this.#db.get<{ doc: string }>("SELECT doc FROM pages WHERE id = ?", pageId);
    const doc = row && readable(row.doc);
    const values = valuesToFind(this.#db, pageId, { typed: false });
    // One deleted for good has no name any more.
    const nameOf = (to: LinkTarget) => (isNamed(to) && linkNameIn(this.#db, to)) || "";
    const files = new Map<string, string>();
    doc?.descendants((node) => {
      const file = attachmentOf(node);
      if (file && !files.has(file.id)) files.set(file.id, file.name);
      return !node.isTextblock;
    });
    for (const { id, name } of filesOfRow(this.#db, pageId)) {
      if (!files.has(id)) files.set(id, name);
    }
    return [
      ...(doc ? [{ text: pageText(doc, nameOf) }] : []),
      ...values.map((text) => ({ text })),
      ...[...files].flatMap(([id, name]) =>
        this.#index.partsOf(id, words).map((text) => ({ text, file: { id, name } })),
      ),
    ];
  }
}
