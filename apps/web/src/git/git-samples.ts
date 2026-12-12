// A Workspace's git for stories: what `git.status` and `git.diff` would
// answer for the sample files (files/file-samples.ts), seeded into Query so
// nothing is fetched.

import type { DiffSide, FileDiff, GitFile, GitStatus } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { sampleModified, sampleOriginal } from "../code/code-samples.ts";
import { gitDiffKey, gitStatusKey } from "./git-query.ts";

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

/** Seeds the Workspace's status, and the sample diffs of both sides. */
export function seedGit(queryClient: QueryClient, workspaceId: string, status: GitStatus): void {
  queryClient.setQueryData(gitStatusKey(workspaceId), status);
  for (const side of ["staged", "unstaged"] as const) {
    for (const [path, diff] of Object.entries(sampleDiffs[side])) {
      queryClient.setQueryData(gitDiffKey(workspaceId, path, side), diff);
    }
  }
}
