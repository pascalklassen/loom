// A Workspace's git for stories: what `git.status` and `git.diff` would
// answer for the sample files (files/file-samples.ts), seeded into Query so
// nothing is fetched.

import type {
  DiffSide,
  FileDiff,
  GitCommit,
  GitFile,
  GitStatus,
  WorkspaceChanges,
} from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { sampleModified, sampleOriginal } from "../code/code-samples.ts";
import {
  compareDiffKey,
  compareKey,
  gitDiffKey,
  gitStatusKey,
  recentCommitsKey,
} from "./git-query.ts";

const file = (
  path: string,
  status: GitFile["status"],
  additions: number,
  deletions: number,
): GitFile => ({ path, status, additions, deletions, binary: false });

export const cleanStatus: GitStatus = { staged: [], unstaged: [], conflicted: [] };

/** Some staged, some not, one file both, a new file and a deleted one. */
export const mixedStatus: GitStatus = {
  staged: [
    file("apps/web/src/workbench/workbench.tsx", "added", 1, 0),
    file("src/count-lines.ts", "modified", 4, 2),
  ],
  unstaged: [
    file("README.md", "modified", 2, 0),
    file("old.txt", "deleted", 0, 3),
    file("src/app.ts", "untracked", 1, 0),
    file("src/count-lines.ts", "modified", 1, 1),
  ],
  conflicted: [],
};

/** A merge left a conflict in one file. */
export const conflictedStatus: GitStatus = {
  staged: [file("package.json", "modified", 1, 1)],
  unstaged: [file("README.md", "modified", 2, 0)],
  conflicted: [file("src/app.ts", "conflicted", 0, 0)],
};

const stagedCountLines = sampleModified.replace(", limit = 10_000", "");

/** The sample diffs, by side and path. */
export const sampleDiffs: Record<DiffSide, Record<string, FileDiff>> = {
  staged: {
    "src/count-lines.ts": {
      path: "src/count-lines.ts",
      original: sampleOriginal,
      modified: stagedCountLines,
      unshown: null,
    },
    "apps/web/src/workbench/workbench.tsx": {
      path: "apps/web/src/workbench/workbench.tsx",
      original: null,
      modified: "export function Workbench() {}\n",
      unshown: null,
    },
    // Nothing of it is staged: the server answers the index on both sides.
    "README.md": {
      path: "README.md",
      original: "# loom-reimagined\n",
      modified: "# loom-reimagined\n",
      unshown: null,
    },
  },
  unstaged: {
    "src/count-lines.ts": {
      path: "src/count-lines.ts",
      original: stagedCountLines,
      modified: sampleModified,
      unshown: null,
    },
    "README.md": {
      path: "README.md",
      original: "# loom-reimagined\n",
      modified: "# loom-reimagined\n\nA personal software factory.\n",
      unshown: null,
    },
    "old.txt": {
      path: "old.txt",
      original: "going soon\nand soon\ngone\n",
      modified: null,
      unshown: null,
    },
    "src/app.ts": {
      path: "src/app.ts",
      original: null,
      modified: 'export const app = "loom";\n',
      unshown: null,
    },
  },
};

const minute = 60_000;
const commit = (
  hash: string,
  subject: string,
  author: string,
  ago: number,
  onBranch: boolean,
): GitCommit => ({ hash, subject, author, at: Date.now() - ago, onBranch });

/** The branch's own commits, the person's and the agent's, then its base's. */
export const sampleCommits: GitCommit[] = [
  commit(
    "e19ac42f0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e",
    "Count lines in streams",
    "Pascal",
    25 * minute,
    true,
  ),
  commit(
    "bd3a910c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a",
    "Add the workbench shell",
    "Claude",
    130 * minute,
    true,
  ),
  commit(
    "f707c23a2b3c4d5e6f7a8b9c0d1e2f3a4b4c5d6e",
    "Land the Changes panel",
    "Pascal",
    3 * 24 * 60 * minute,
    false,
  ),
  commit(
    "0a1b2c3d4e5f60718293a4b5c6d7e8f901234567",
    "Take Relay's dark tokens",
    "Pascal",
    5 * 24 * 60 * minute,
    false,
  ),
];

/** What `workspace.changes` answers for the sample Workspace: its change against the base. */
export const sampleComparison: WorkspaceChanges = {
  base: "f707c23a2b3c4d5e6f7a8b9c0d1e2f3a4b4c5d6e",
  files: [
    { path: "README.md", status: "modified", additions: 2, deletions: 0, binary: false },
    { path: "src/app.ts", status: "added", additions: 1, deletions: 0, binary: false },
    { path: "src/count-lines.ts", status: "modified", additions: 5, deletions: 3, binary: false },
  ],
};

const comparedDiffs: FileDiff[] = [
  sampleDiffs.unstaged["README.md"]!,
  sampleDiffs.unstaged["src/app.ts"]!,
  { path: "src/count-lines.ts", original: sampleOriginal, modified: sampleModified, unshown: null },
];

/**
 * Seeds the Workspace's status, the sample diffs of both sides, its recent
 * commits and its comparison with the base.
 */
export function seedGit(queryClient: QueryClient, workspaceId: string, status: GitStatus): void {
  queryClient.setQueryData(gitStatusKey(workspaceId), status);
  queryClient.setQueryData(recentCommitsKey(workspaceId), sampleCommits);
  queryClient.setQueryData(compareKey(workspaceId), sampleComparison);
  for (const diff of comparedDiffs) {
    queryClient.setQueryData(compareDiffKey(workspaceId, diff.path), diff);
  }
  for (const side of ["staged", "unstaged"] as const) {
    for (const [path, diff] of Object.entries(sampleDiffs[side])) {
      // Any digest will do: no story's staging reaches a server that checks it.
      queryClient.setQueryData(gitDiffKey(workspaceId, path, side), {
        ...diff,
        hash: `sample:${side}:${path}`,
      });
    }
  }
}
