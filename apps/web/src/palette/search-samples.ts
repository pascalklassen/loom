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
  /** The PDFs in Pages, and what they say, by the Page's `textKeys`. */
  readonly pdfs = new Map<string, { id: string; name: string; text: string }>();
  /** Thrown at the next search. */
  refusal: Error | null = null;

  constructor(queryClient: QueryClient) {
    this.#queryClient = queryClient;
  }

  readonly find = async ({
    text,
    projectId,
    recent,
    only = {},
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
      { projectId, recent, only },
    );
    return {
      results: found.slice(after, after + resultsAtOnce).map(({ thing, by }) => {
        const { kind, id, closed, textKey = "" } = thing;
        const pdf = this.pdfs.get(textKey);
        const passage =
          by === "text" ? passageIn([this.texts.get(textKey) ?? "", pdf?.text ?? ""], words) : null;
        const file = passage?.text === 1 && pdf ? { file: { id: pdf.id, name: pdf.name } } : {};
        return { kind, id, closed, by, passage: passage && excerptOf(passage), ...file };
      }),
      more: found.length > after + resultsAtOnce,
      inTrash: entriesFound(list(trashQuery), has, words, this.#index),
    };
  };

  readonly #index: FindableTexts = {
    having: (word) => this.#holding([...this.texts.keys(), ...this.pdfs.keys()], word),
    havingAmong: (keys, word) => this.#holding(keys, word),
  };

  #holding(keys: readonly string[], word: string): Set<string> {
    const says = (key: string) => [this.texts.get(key), this.pdfs.get(key)?.text].join("\n");
    return new Set(keys.filter((key) => fold(says(key)).includes(word)));
  }
}
