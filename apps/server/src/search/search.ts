// Search over everything in Loom: names from the lists of what there is, texts
// from the index (search-index.ts). What matches and in which order is the
// contract's (search-match.ts, search-order.ts), so a window marks the same words.

import {
  excerptOf,
  findThings,
  pageTitle,
  passageIn,
  resultsAtOnce,
  searchWords,
  workspaceStateFacts,
  type Findable,
  type FoundThing,
  type Page,
  type Project,
  type SearchedFrom,
  type SearchResult,
  type SearchResults,
  type Session,
  type Workspace,
} from "@loom/contract";
import { pageText } from "@loom/pages";
import type { Database } from "../db/database.ts";
import { chatKey, pageKey, readable, SearchIndex } from "./search-index.ts";

export interface SearchOptions {
  db: Database;
  projects: () => readonly Project[];
  workspaces: () => readonly Workspace[];
  sessions: () => readonly Session[];
  pages: () => readonly Page[];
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
    const found = findThings(this.#things(), words, this.#index, from);
    return {
      results: found.slice(after, after + resultsAtOnce).map((each) => this.#shown(each, words)),
      more: found.length > after + resultsAtOnce,
    };
  }

  /** Indexes what the index hasn't seen yet; see `SearchIndex.catchUp`. */
  catchUp(): Promise<void> {
    return this.#index.catchUp();
  }

  stop(): void {
    this.#index.stop();
  }

  /** What there is to find, with a name and a text each. What a removed Project held isn't there. */
  #things(): Findable[] {
    const projects = new Map(this.#has.projects().map((project) => [project.id, project.name]));
    const workspaces = this.#has.workspaces();
    const closed = new Set(
      workspaces.filter(({ state }) => workspaceStateFacts[state].ended).map(({ id }) => id),
    );
    const sessions = new Map(this.#has.sessions().map((session) => [session.id, session]));
    /** A Workspace is its current chat: one result for both, by the Workspace's name. */
    const current = new Set(workspaces.map(({ sessionId }) => sessionId));
    const things: Omit<Findable, "project">[] = [
      ...workspaces.map(({ id, projectId, title, sessionId, updatedAt }) => ({
        kind: "workspace" as const,
        id,
        projectId,
        name: title,
        closed: closed.has(id),
        changedAt: Math.max(updatedAt, sessions.get(sessionId ?? "")?.updatedAt ?? 0),
        ...(sessionId ? { textKey: chatKey(sessionId) } : {}),
      })),
      ...[...sessions.values()]
        .filter(({ id }) => !current.has(id))
        .map(({ id, projectId, workspaceId, title, updatedAt }) => ({
          kind: "chat" as const,
          id,
          projectId,
          name: title,
          closed: workspaceId !== undefined && closed.has(workspaceId),
          changedAt: updatedAt,
          textKey: chatKey(id),
        })),
      ...this.#has.pages().map((page) => ({
        kind: "page" as const,
        id: page.id,
        projectId: page.projectId,
        name: pageTitle(page),
        closed: page.workspaceId !== null && closed.has(page.workspaceId),
        changedAt: page.updatedAt,
        textKey: pageKey(page.id),
      })),
    ];
    return [
      ...[...projects].map(([id, name]) => ({
        kind: "project" as const,
        id,
        projectId: id,
        name,
        project: null,
        closed: false,
        changedAt: 0,
      })),
      ...things.flatMap((thing) => {
        const project = projects.get(thing.projectId);
        return project === undefined ? [] : [{ ...thing, project }];
      }),
    ];
  }

  #shown({ thing, by }: FoundThing<Findable>, words: readonly string[]): SearchResult {
    const { kind, id, closed, textKey = "" } = thing;
    const texts =
      by !== "text"
        ? []
        : kind === "page"
          ? this.#pageTexts(id)
          : this.#index.saidIn(textKey.slice(chatKey("").length), words);
    const passage = passageIn(texts, words);
    return { kind, id, by, closed, passage: passage && excerptOf(passage) };
  }

  #pageTexts(pageId: string): string[] {
    const row = this.#db.get<{ doc: string }>("SELECT doc FROM pages WHERE id = ?", pageId);
    const doc = row && readable(row.doc);
    return doc ? [pageText(doc)] : [];
  }
}
