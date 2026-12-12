// @vitest-environment happy-dom
// What a Workspace's git status says about one file (plan step 8.9): its
// badge, the order Next file follows, and which diff opens first; and a new
// status replacing the cached one.

import type { GitFile, GitStatus } from "@loom/contract";
import { QueryClient, type QueryKey } from "@tanstack/react-query";
import { expect, test } from "vitest";
import {
  applyGitStatus,
  compareDiffKey,
  compareKey,
  defaultSide,
  gitBadgeOf,
  gitDiffKey,
  gitStatusKey,
  recentCommitsKey,
  refreshGit,
  sidePaths,
} from "./git-query.ts";

const workspaceId = "6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e6f";

const file = (path: string, status: GitFile["status"]): GitFile => ({
  path,
  status,
  additions: 1,
  deletions: 0,
  binary: false,
});

const status: GitStatus = {
  staged: [file("src/new.ts", "added"), file("src/both.ts", "modified")],
  unstaged: [
    file("src/both.ts", "modified"),
    file("notes.txt", "untracked"),
    file("README.md", "modified"),
  ],
  conflicted: [file("src/clash.ts", "conflicted")],
};

test("a file's badge: conflicted, untracked, added, else modified", () => {
  expect(
    ["src/clash.ts", "notes.txt", "src/new.ts", "src/both.ts", "README.md", "clean.ts"].map(
      (path) => gitBadgeOf(status, path),
    ),
  ).toEqual(["!", "U", "A", "M", "M", null]);
  expect(gitBadgeOf(undefined, "README.md")).toBeNull();
});

test("Next file goes through the side's files by path", () => {
  expect(sidePaths(status, "staged")).toEqual(["src/both.ts", "src/new.ts"]);
  expect(sidePaths(status, "unstaged")).toEqual([
    "README.md",
    "notes.txt",
    "src/both.ts",
    "src/clash.ts",
  ]);
  expect(sidePaths(undefined, "staged")).toEqual([]);
});

test("a diff opens on what isn't staged yet, else on what is", () => {
  expect(defaultSide(status, "src/both.ts")).toBe("unstaged");
  expect(defaultSide(status, "src/new.ts")).toBe("staged");
  expect(defaultSide(status, "src/clash.ts")).toBe("unstaged");
  expect(defaultSide(undefined, "README.md")).toBe("unstaged");
});

test("a new status replaces the cached one, and the Workspace's diffs are read again", () => {
  const queryClient = new QueryClient();
  const diff = gitDiffKey(workspaceId, "src/both.ts", "staged");
  const elsewhere = gitDiffKey("00000000-0000-4000-8000-000000000000", "src/both.ts", "staged");
  for (const key of [diff, elsewhere]) {
    queryClient.setQueryData(key, {
      path: "src/both.ts",
      original: "",
      modified: "",
      unshown: null,
      hash: "",
    });
  }
  applyGitStatus(queryClient, workspaceId, status);
  expect(queryClient.getQueryData(gitStatusKey(workspaceId))).toEqual(status);
  expect(queryClient.getQueryState(diff)?.isInvalidated).toBe(true);
  expect(queryClient.getQueryState(elsewhere)?.isInvalidated).toBe(false);
});

test("after a gap in the stream, the status, diffs, commits and comparison are all read again", () => {
  const queryClient = new QueryClient();
  const keys = [
    gitStatusKey(workspaceId),
    gitDiffKey(workspaceId, "src/both.ts", "unstaged"),
    recentCommitsKey(workspaceId),
    compareKey(workspaceId),
    compareDiffKey(workspaceId, "src/both.ts"),
  ];
  for (const key of keys) queryClient.setQueryData<unknown>(key as QueryKey, {});
  refreshGit(queryClient, workspaceId);
  expect(keys.map((key) => queryClient.getQueryState(key)?.isInvalidated)).toEqual(
    keys.map(() => true),
  );
});
