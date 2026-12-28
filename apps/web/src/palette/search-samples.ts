// Search for the stories: the server's own matching and order, over the story's lists
// and the texts it is given.

import {
  entriesFound,
  excerptOf,
  findThings,
  fold,
  passageIn,
  resultsAtOnce,
  searchWords,
  thingsToFind,
  type FindableTexts,
  type SearchInput,
  type Project,
  type SearchResults,
  type Session,
  type Workspace,
} from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { trashQuery } from "../trash/trash-query.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import type { SearchServer } from "./search-server.ts";

export class SampleSearchServer implements SearchServer {
  readonly #queryClient: QueryClient;
  /** What Pages and chats say, by `textKeys`. */
  readonly texts = new Map<string, string>();
  /** Thrown at the next search. */
  refusal: Error | null = null;

  constructor(queryClient: QueryClient) {
    this.#queryClient = queryClient;
  }

  readonly find = async ({
    text,
    projectId,
    recent,
    after = 0,
  }: SearchInput): Promise<SearchResults> => {
    if (this.refusal) throw this.refusal;
    const list = <T>(query: { queryKey: readonly unknown[] }) =>
      this.#queryClient.getQueryData<T[]>(query.queryKey) ?? [];
    const words = searchWords(text);
    const has = {
      projects: list<Project>(projectsQuery),
      workspaces: list<Workspace>(workspacesQuery),
      sessions: list<Session>(sessionsQuery),
    };
    const found = findThings(
      thingsToFind({ ...has, pages: list(pagesQuery) }),
      words,
      this.#index,
      { projectId, recent },
    );
    return {
      results: found.slice(after, after + resultsAtOnce).map(({ thing, by }) => {
        const passage =
          by === "text" ? passageIn([this.texts.get(thing.textKey ?? "") ?? ""], words) : null;
        const { kind, id, closed } = thing;
        return { kind, id, closed, by, passage: passage && excerptOf(passage) };
      }),
      more: found.length > after + resultsAtOnce,
      inTrash: entriesFound(list(trashQuery), has, words, this.#index),
    };
  };

  readonly #index: FindableTexts = {
    having: (word) => this.#holding([...this.texts.keys()], word),
    havingAmong: (keys, word) => this.#holding(keys, word),
  };

  #holding(keys: readonly string[], word: string): Set<string> {
    return new Set(keys.filter((key) => fold(this.texts.get(key) ?? "").includes(word)));
  }
}
