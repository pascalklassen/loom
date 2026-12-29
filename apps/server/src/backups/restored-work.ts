// What a restored database says about Workspaces, brought in line with the
// folders that are there today. It only reads folders and branches: a restore
// touches neither. The rows are changed before the database takes its place,
// so that nothing a restart does by itself (finishing a removal, rolling back a
// create) meets a folder that has moved on since the backup.

import { existsSync } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Database } from "../db/database.ts";
import { runGitIn } from "../git/git-runner.ts";
import { pathKey } from "../paths.ts";
import { revParse } from "../worktrees/branch-removal.ts";

export interface WorktreeOnDisk {
  path: string;
  /** Null when none is checked out there, or git can't tell. */
  branch: string | null;
}

/**
 * Closes each Workspace whose Worktree is gone, and makes the others' ready
 * whatever was happening to them when the backup was made. Returns how many
 * Workspaces it closed. The Tasks they were started from go back once Loom starts
 * on it (`Workspaces.recover`).
 */
export async function settleWorkspaces(db: Database, now: number): Promise<number> {
  const rows = db.all<{ id: string; path: string; branch: string; repository: string | null }>(
    `SELECT t.id, t.path, t.branch, p.path AS repository FROM worktrees t
       LEFT JOIN projects p ON p.id = t.project_id WHERE t.state != 'removed'`,
  );
  const settled = await Promise.all(
    rows.map(async ({ id, path, branch, repository }) => {
      if (existsSync(path)) return { id, there: true, branchKept: null };
      // Without the repository, whether the branch is there can't be told.
      const tip =
        repository && existsSync(repository)
          ? await revParse(repository, `refs/heads/${branch}`).catch(() => undefined)
          : undefined;
      return { id, there: false, branchKept: tip === undefined ? null : Number(tip !== null) };
    }),
  );
  return db.write((tx) => {
    let closed = 0;
    for (const { id, there, branchKept } of settled) {
      const workspace = tx.get<{ id: string; state: string }>(
        "SELECT id, state FROM workspaces WHERE worktree_id = ?",
        id,
      );
      if (there && workspace) {
        tx.run("UPDATE worktrees SET state = 'ready', last_error = NULL WHERE id = ?", id);
        continue;
      }
      // Its folder is gone, or was just being made and belongs to no Workspace yet.
      tx.run(
        "UPDATE worktrees SET state = 'removed', branch_kept = ?, last_error = NULL, removed_at = ? WHERE id = ?",
        branchKept,
        now,
        id,
      );
      if (!workspace || workspace.state === "closed" || workspace.state === "failed") continue;
      tx.run(
        "UPDATE workspaces SET state = 'closed', last_error = NULL, updated_at = ? WHERE id = ?",
        now,
        workspace.id,
      );
      closed += 1;
    }
    return closed;
  });
}

/** Those of `there` that no Workspace of the restored database works in, each with its branch. */
export async function unknownWorktrees(
  db: Database,
  there: readonly WorktreeOnDisk[],
): Promise<WorktreeOnDisk[]> {
  const known = new Set(
    db
      .all<{ path: string }>("SELECT path FROM worktrees WHERE state = 'ready'")
      .map(({ path }) => pathKey(path)),
  );
  return Promise.all(
    there
      .filter(({ path }) => !known.has(pathKey(path)) && existsSync(path))
      .map(async ({ path, branch }) => ({ path, branch: (await branchAt(path)) ?? branch })),
  );
}

/**
 * The Worktrees in `roots`, for when no database says which there are: every
 * `<root>/<Project>/<name>` that git calls one.
 */
export async function worktreesUnder(roots: readonly string[]): Promise<WorktreeOnDisk[]> {
  const paths = new Map<string, string>();
  for (const root of roots) {
    for (const project of await foldersIn(root)) {
      for (const path of await foldersIn(project)) {
        // In a Worktree `.git` is a file; in a repository of its own, a folder.
        const git = await lstat(join(path, ".git")).catch(() => null);
        if (git?.isFile()) paths.set(pathKey(path), path);
      }
    }
  }
  return [...paths.values()].toSorted().map((path) => ({ path, branch: null }));
}

async function branchAt(path: string): Promise<string | null> {
  try {
    return (await runGitIn(path, ["symbolic-ref", "--short", "HEAD"])).stdout.trim() || null;
  } catch {
    return null;
  }
}

async function foldersIn(folder: string): Promise<string[]> {
  return (await readdir(folder, { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => join(folder, name));
}
