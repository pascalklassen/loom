// A Workspace's git through Query: its status, a file's staged or unstaged
// diff, staging, commits and the branch's recent ones. The status is kept fresh
// by the Workspace's stream (git-events.ts); a staging or commit call answers
// the new status, which goes straight into the cache, and every new status
// reads the recent commits and the whole change again, since a
// commit, the agent's too, changes the status.

import {
  workspaceActions,
  type DiffHunk,
  type DiffSide,
  type GitFile,
  type GitStatus,
} from "@loom/contract";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { commitMessageKey, useComposerStore } from "../chats/composer-store.ts";
import { readAgain, readAgainIfReading } from "../live/read-again.ts";
import { client, orpc } from "../rpc/client.ts";
import { refusalOf } from "../workspaces/workspace-refusal.ts";
import { useWorkspace } from "../workspaces/workspaces-query.ts";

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

/**
 * Whether the Workspace's Worktree can be read now, as its lifecycle says:
 * not while it is being made or set up, nor once it is closed. Asked before
 * then, the server refuses (409).
 */
export function useCheckoutReadable(workspaceId: string | null): boolean {
  const workspace = useWorkspace(workspaceId ?? "");
  return workspace !== undefined && workspaceActions(workspace).changes.allowed;
}

/** The Workspace's git status while its Worktree can be read; nothing otherwise. */
export function useReadableGitStatus(workspaceId: string | null) {
  const readable = useCheckoutReadable(workspaceId);
  return useGitStatus(readable ? workspaceId : null);
}

/** How many files the Workspace changed; undefined until its status is read. */
export function useChangedCount(workspaceId: string | null): number | undefined {
  const status = useReadableGitStatus(workspaceId).data;
  // A file both staged and changed again counts once.
  return (
    status &&
    new Set([...status.staged, ...status.unstaged, ...status.conflicted].map(({ path }) => path))
      .size
  );
}

export function useGitDiff(workspaceId: string, path: string, side: DiffSide) {
  return useQuery(orpc.git.diff.queryOptions({ input: { workspaceId, path, side } }));
}

/**
 * A new status, from a staging call or the stream: the cache takes it, and
 * diffs, recent commits and the whole change are read again.
 */
export function applyGitStatus(
  queryClient: QueryClient,
  workspaceId: string,
  status: GitStatus,
): void {
  queryClient.setQueryData(gitStatusKey(workspaceId), status);
  // A read of the status that runs now may answer an older one.
  readAgainIfReading(queryClient, gitStatusKey(workspaceId));
  invalidateDiffs(queryClient, workspaceId);
  invalidateHistory(queryClient, workspaceId);
}

/**
 * After a gap in the Workspace's stream: its status, diffs, recent commits
 * and whole change are all read again.
 */
export function refreshGit(queryClient: QueryClient, workspaceId: string): void {
  readAgain(queryClient, gitStatusKey(workspaceId));
  invalidateDiffs(queryClient, workspaceId);
  invalidateHistory(queryClient, workspaceId);
}

export function recentCommitsKey(workspaceId: string) {
  return orpc.git.recentCommits.queryKey({ input: { workspaceId } });
}

/** The commits the Workspace's branch reaches, newest first: its own, then its base's. */
export function useRecentCommits(workspaceId: string) {
  return useQuery(orpc.git.recentCommits.queryOptions({ input: { workspaceId } }));
}

export function wholeChangeKey(workspaceId: string) {
  return orpc.workspace.changes.queryKey({ input: { workspaceId } });
}

/** The files the Workspace changed against where it forked from its base, commits and all; nothing while `workspaceId` is null. */
export function useWholeChange(workspaceId: string, readable: boolean) {
  return useQuery({
    ...orpc.workspace.changes.queryOptions({ input: { workspaceId } }),
    enabled: readable,
  });
}

export function wholeDiffKey(workspaceId: string, path: string) {
  return orpc.workspace.fileDiff.queryKey({ input: { workspaceId, path } });
}

/** One file of the whole change, before it and now. */
export function useWholeDiff(workspaceId: string, path: string) {
  return useQuery(orpc.workspace.fileDiff.queryOptions({ input: { workspaceId, path } }));
}

/** Reads the Workspace's recent commits and its whole change again. */
function invalidateHistory(queryClient: QueryClient, workspaceId: string): void {
  const ofWorkspace = (query: { queryKey: readonly unknown[] }) =>
    (query.queryKey[1] as { input?: { workspaceId?: string } } | undefined)?.input?.workspaceId ===
    workspaceId;
  for (const key of [orpc.git.recentCommits.key(), orpc.workspace.changes.key()]) {
    void queryClient.invalidateQueries({ queryKey: key, predicate: ofWorkspace });
  }
}

/** Commits what is staged; the answered status replaces the cached one. */
export function useCommit(workspaceId: string) {
  const queryClient = useQueryClient();
  const key = commitMessageKey(workspaceId);
  const { take, restore } = useComposerStore.getState();
  return useMutation({
    ...orpc.git.commit.mutationOptions(),
    // As in a chat's message box: what is typed from now on is the next one's.
    onMutate: () => take(key),
    onError: (_error, _input, sent) => sent && restore(key, sent),
    onSuccess: ({ status }) => applyGitStatus(queryClient, workspaceId, status),
  });
}

/**
 * Drafts a commit message from what is staged, in one model call. It takes the place of
 * the message there was; one typed on since stays, after it.
 */
export function useDraftMessage(workspaceId: string) {
  const key = commitMessageKey(workspaceId);
  const now = () => useComposerStore.getState().words[key] ?? "";
  return useMutation({
    ...orpc.git.draftMessage.mutationOptions(),
    onMutate: now,
    onSuccess: ({ message }, _input, before) => {
      const { setWords, restore } = useComposerStore.getState();
      if (now() === before) setWords(key, message);
      else restore(key, { words: message, chips: [] });
    },
  });
}

/** Reads the Workspace's open diffs again, or only those of `paths`. */
export function invalidateDiffs(
  queryClient: QueryClient,
  workspaceId: string,
  paths?: readonly string[],
): void {
  for (const queryKey of [orpc.git.diff.key(), orpc.workspace.fileDiff.key()]) {
    void queryClient.invalidateQueries({
      queryKey,
      predicate: (query) => {
        const input = (query.queryKey[1] as { input?: { workspaceId: string; path: string } })
          ?.input;
        if (input?.workspaceId !== workspaceId) return false;
        return !paths || paths.includes(input.path);
      },
    });
  }
}

/**
 * What a staging call does: one file, one hunk of a file's diff (whose
 * `hash` it names), or everything, onto or out of the index.
 */
export type StageRequest =
  | { action: "stage" | "unstage"; path: string }
  | { action: "stageHunk" | "unstageHunk"; path: string; hunk: DiffHunk; diffHash: string }
  | { action: "stageAll" | "unstageAll" };

/**
 * Stages and unstages files of the Workspace; the answered status replaces
 * the cached one. A hunk refused as stale reads its file's diffs again.
 */
export function useStaging(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: StageRequest) => {
      switch (request.action) {
        case "stage":
          return client.git.stage({ workspaceId, path: request.path });
        case "unstage":
          return client.git.unstage({ workspaceId, path: request.path });
        case "stageHunk":
        case "unstageHunk": {
          const { action, ...input } = request;
          return client.git[action]({ workspaceId, ...input });
        }
        case "stageAll":
          return client.git.stageAll({ workspaceId });
        case "unstageAll":
          return client.git.unstageAll({ workspaceId });
      }
    },
    onSuccess: (status) => applyGitStatus(queryClient, workspaceId, status),
    onError: (error, request) => {
      if (refusalOf(error) === "stale-hunk" && "path" in request) {
        invalidateDiffs(queryClient, workspaceId, [request.path]);
      }
    },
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
