// A Workspace's git through Query (plan step 8.9): its status, a file's staged
// or unstaged diff, and staging. The status is kept fresh by the Workspace's
// stream (git-events.ts); a staging call answers the new status, which goes
// straight into the cache.

import type { DiffSide, GitFile, GitStatus } from "@loom/contract";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { client, orpc } from "../rpc/client.ts";

export function gitStatusKey(workspaceId: string) {
  return orpc.git.status.queryKey({ input: { workspaceId } });
}

export function gitDiffKey(workspaceId: string, path: string, side: DiffSide) {
  return orpc.git.diff.queryKey({ input: { workspaceId, path, side } });
}

/** The Workspace's git status; nothing while `workspaceId` is null. */
export function useGitStatus(workspaceId: string | null) {
  return useQuery({
    ...orpc.git.status.queryOptions({ input: { workspaceId: workspaceId ?? "" } }),
    enabled: workspaceId !== null,
  });
}

export function useGitDiff(workspaceId: string, path: string, side: DiffSide) {
  return useQuery(orpc.git.diff.queryOptions({ input: { workspaceId, path, side } }));
}

/** A new status, from a staging call or the stream: the cache takes it, and diffs are read again. */
export function applyGitStatus(
  queryClient: QueryClient,
  workspaceId: string,
  status: GitStatus,
): void {
  queryClient.setQueryData(gitStatusKey(workspaceId), status);
  invalidateDiffs(queryClient, workspaceId);
}

/** Reads the Workspace's open diffs again, or only those of `paths`. */
export function invalidateDiffs(
  queryClient: QueryClient,
  workspaceId: string,
  paths?: readonly string[],
): void {
  void queryClient.invalidateQueries({
    queryKey: orpc.git.diff.key(),
    predicate: (query) => {
      const input = (query.queryKey[1] as { input?: { workspaceId: string; path: string } })?.input;
      if (input?.workspaceId !== workspaceId) return false;
      return !paths || paths.includes(input.path);
    },
  });
}

/** What a staging call does: one file, or everything, onto or out of the index. */
export type StageRequest =
  | { action: "stage" | "unstage"; path: string }
  | { action: "stageAll" | "unstageAll" };

/** Stages and unstages files of the Workspace; the answered status replaces the cached one. */
export function useStaging(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: StageRequest) => {
      switch (request.action) {
        case "stage":
          return client.git.stage({ workspaceId, path: request.path });
        case "unstage":
          return client.git.unstage({ workspaceId, path: request.path });
        case "stageAll":
          return client.git.stageAll({ workspaceId });
        case "unstageAll":
          return client.git.unstageAll({ workspaceId });
      }
    },
    onSuccess: (status) => applyGitStatus(queryClient, workspaceId, status),
  });
}

/** The git status letter of a file (docs/STYLEGUIDE.md, Colour roles), or null when it is clean. */
export type GitBadge = "M" | "U" | "A" | "!";

export function gitBadgeOf(status: GitStatus | undefined, path: string): GitBadge | null {
  if (!status) return null;
  if (status.conflicted.some((file) => file.path === path)) return "!";
  const unstaged = status.unstaged.find((file) => file.path === path);
  if (unstaged?.status === "untracked") return "U";
  const staged = status.staged.find((file) => file.path === path);
  if (staged?.status === "added" || staged?.status === "renamed") return "A";
  if (unstaged?.status === "added") return "A";
  if (staged || unstaged) return "M";
  return null;
}

/**
 * The files a side's diffs go through with Next file, by path: the staged
 * ones, or the unstaged and conflicted ones.
 */
export function sidePaths(status: GitStatus | undefined, side: DiffSide): string[] {
  if (!status) return [];
  const files = side === "staged" ? status.staged : [...status.conflicted, ...status.unstaged];
  return files.map((file) => file.path).toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Which side a diff of `path` opens on when nothing says: what isn't staged yet, else what is. */
export function defaultSide(status: GitStatus | undefined, path: string): DiffSide {
  const inList = (files: readonly GitFile[] | undefined) =>
    files?.some((file) => file.path === path) ?? false;
  if (inList(status?.unstaged) || inList(status?.conflicted)) return "unstaged";
  return inList(status?.staged) ? "staged" : "unstaged";
}
