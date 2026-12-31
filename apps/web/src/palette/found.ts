// What Search found so far: things by the server, and the files of the Workspace or
// Project the person is in, which this window has, in one list. Names come before
// text, so the files come among the names.

import { matchName, searchWords, type SearchedFrom, type SearchResult } from "@loom/contract";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { use, useMemo } from "react";
import { checkoutOf, useFileTree } from "../files/files-query.ts";
import { useCheckoutReadable } from "../git/git-query.ts";
import { checkoutHere } from "../shell/here.ts";
import { askedOf, isNarrow, type Narrowing } from "./narrow-search.tsx";
import { SearchServerContext } from "./search-server.ts";

export interface FileFound {
  kind: "file";
  path: string;
  by: "name" | "typo";
}
export type Found = { kind: "thing"; result: SearchResult } | FileFound;

export interface FoundSoFar {
  /** The text these were found by: the one before, while the answer to the next is on its way. */
  found: Found[];
  /** How many entries of the Trash hold a match too. */
  inTrash: number;
  /** Whether they answer what is typed now. */
  settled: boolean;
  failure: Error | null;
  /** Brings the next ones; undefined once these are all, or while some are on their way. */
  more: (() => void) | undefined;
}

/** Without words there is something only where Search is narrowed: all that is left. */
export function useFound(
  typed: string,
  from: Pick<SearchedFrom, "projectId" | "recent">,
  narrowing: Narrowing,
): FoundSoFar {
  const server = use(SearchServerContext);
  const text = typed.trim();
  const only = askedOf(narrowing);
  const isAsked = only !== null && (text !== "" || isNarrow(narrowing));
  const things = useInfiniteQuery({
    queryKey: ["search", "find", text, from, only],
    queryFn: ({ pageParam, signal }) =>
      server.find(
        {
          text,
          projectId: from.projectId,
          recent: from.recent.slice(0, 50),
          only: only ?? {},
          after: pageParam,
        },
        signal,
      ),
    initialPageParam: 0,
    getNextPageParam: (last, _pages, after) =>
      last.more ? after + last.results.length : undefined,
    placeholderData: keepPreviousData,
    enabled: isAsked,
    // What is written meanwhile is found the next time.
    staleTime: 0,
    gcTime: 10_000,
    retry: false,
  });
  const files = useFilesFound(text, narrowing);
  const { hasNextPage, isFetching, fetchNextPage } = things;
  // Not what the search before this one found.
  const data = isAsked ? things.data : undefined;
  const found = useMemo(
    () =>
      merged(
        data?.pages.flatMap(({ results }) => results),
        data !== undefined && hasNextPage,
        files,
      ),
    [data, hasNextPage, files],
  );
  return {
    found,
    inTrash: data?.pages.at(-1)?.inTrash.length ?? 0,
    settled:
      files !== undefined &&
      (!isAsked || things.isError || (data !== undefined && !things.isPlaceholderData)),
    failure: isAsked ? things.error : null,
    more: isAsked && hasNextPage && !isFetching ? () => void fetchNextPage() : undefined,
  };
}

/** Names, files by their names, the same with a slip, then what matches in the text. */
function merged(results: SearchResult[] = [], more: boolean, files: FileFound[] = []): Found[] {
  // Two pages of results may share one that changed its place in between.
  const once = [
    ...new Map(results.map((result) => [`${result.kind}:${result.id}`, result])).values(),
  ];
  const last = once.at(-1)?.by;
  const list: Found[] = [];
  for (const by of ["name", "typo", "text"] as const) {
    list.push(
      ...once
        .filter((result) => result.by === by)
        .map((result) => ({ kind: "thing", result }) as const),
    );
    // There are more of these to come: what is after them would move.
    if (more && last === by) break;
    list.push(...files.filter((file) => file.by === by));
  }
  return list;
}

/** The files of the checkout the person is in, by name; undefined until they are read. */
function useFilesFound(
  text: string,
  { projectId, kind, changed }: Narrowing,
): FileFound[] | undefined {
  const here = checkoutHere(useRouter());
  // Nobody knows when one was changed.
  const isLeft =
    text !== "" &&
    changed === null &&
    (kind === null || kind === "file") &&
    (projectId === null || projectId === here?.projectId);
  const workspaceId = here?.workspaceId ?? null;
  // A Workspace's files are read once its Worktree can be; a Project's always.
  const readable = useCheckoutReadable(workspaceId) || !workspaceId;
  const checkout =
    here && readable && isLeft ? checkoutOf({ workspaceId, projectId: here.projectId }) : null;
  const tree = useFileTree(checkout);
  const paths = checkout && !tree.isError ? tree.data?.paths : noPaths;
  return useMemo(() => {
    if (!paths) return undefined;
    const words = searchWords(text);
    // A path is typed as a whole; else some of the words may name its folders, as a Project's name may.
    const wholePath = text.includes("/");
    return paths.flatMap((path) => {
      const slash = path.lastIndexOf("/");
      const by = matchName(
        wholePath
          ? { name: path, project: null }
          : { name: path.slice(slash + 1), project: path.slice(0, Math.max(slash, 0)) },
        words,
      );
      return by ? [{ kind: "file" as const, path, by }] : [];
    });
  }, [paths, text]);
}

const noPaths: readonly string[] = [];

/** The entries of the Trash that Search's text leads to, by their ids. */
export function useFoundInTrash(text: string | undefined) {
  const server = use(SearchServerContext);
  const { data, error } = useQuery({
    queryKey: ["search", "trash", text],
    queryFn: ({ signal }) => server.find({ text: text!, projectId: null, recent: [] }, signal),
    enabled: text !== undefined,
    staleTime: 0,
    retry: false,
  });
  return { ids: data?.inTrash, failure: error };
}
