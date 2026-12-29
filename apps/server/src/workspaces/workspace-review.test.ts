import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Workspace } from "@loom/contract";
import { afterEach, beforeEach, expect, test } from "vitest";
import { fakeAdapter } from "../agents/fake/fake-adapter.ts";
import { openStores, type Stores } from "../db/stores.ts";
import { runGit } from "../git/git-runner.ts";
import { Projects } from "../projects/projects.ts";
import { Sessions } from "../sessions/sessions.ts";
import { messagesWith } from "../testing/message-attachments.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { Worktrees } from "../worktrees/worktrees.ts";
import { Workspaces } from "./workspaces.ts";

let dataDir: string;
let repoDir: string;
let repo: string;
let root: string;
let stores: Stores;
let sessions: Sessions;
let workspaces: Workspaces;
let projectId: string;

const git = (cwd: string, ...args: string[]) =>
  runGit(["-c", "user.name=T", "-c", "user.email=t@t.invalid", ...args], { cwd, kind: "write" });

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-review-"));
  root = join(realpathSync.native(mkdtempSync(join(tmpdir(), "loom-root-"))), "worktrees");
  stores = openStores(dataDir);
  const projects = new Projects(stores.db);
  repo = await makeRepo("shop");
  repoDir = dirname(repo);
  for (const [file, text] of [
    ["kept.txt", "one\ntwo\nthree\n"],
    ["gone.txt", "bye\n"],
    ["old-name.txt", "moving\nalong\nnicely\n"],
  ] as const) {
    await writeFile(join(repo, file), text);
  }
  await git(repo, "add", ".");
  await git(repo, "commit", "-m", "Files");
  projectId = (await projects.add({ path: repo })).id;
  sessions = new Sessions({
    db: stores.db,
    projects,
    adapter: fakeAdapter({ chunkDelayMs: 1 }),
    emptyFolder: dataDir,
    messages: messagesWith(dataDir),
    flushMs: 5,
  });
  const worktrees = new Worktrees({ db: stores.db, projects, root: () => root });
  workspaces = new Workspaces({ db: stores.db, projects, sessions, worktrees });
});
afterEach(async () => {
  await sessions.close();
  stores.close();
  for (const dir of [dataDir, repoDir, dirname(root)]) {
    rmSync(dir, { recursive: true, force: true });
  }
});

async function openWorkspace(): Promise<Workspace> {
  const created = workspaces.create({ projectId, text: "hello" });
  for (let i = 0; i < 500; i += 1) {
    const workspace = workspaces.get(created.id)!;
    const session = workspace.sessionId ? sessions.get(workspace.sessionId) : undefined;
    if (workspace.state === "open" && session?.state === "idle" && session.lastTurn)
      return workspace;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("The Workspace didn't open");
}

test("changes list commits, uncommitted edits, new, deleted and renamed files", async () => {
  const workspace = await openWorkspace();
  const path = workspace.worktree!.path;
  await writeFile(join(path, "kept.txt"), "one\nTWO\nthree\nfour\n");
  await git(path, "commit", "-am", "Edit kept");
  await rm(join(path, "gone.txt"));
  await git(path, "mv", "old-name.txt", "new-name.txt");
  await writeFile(join(path, "fresh.txt"), "new\nfile\n");

  const changes = await workspaces.changes(workspace.id);
  expect(changes.files).toEqual([
    { path: "fresh.txt", status: "added", additions: 2, deletions: 0, binary: false },
    { path: "gone.txt", status: "deleted", additions: 0, deletions: 1, binary: false },
    { path: "kept.txt", status: "modified", additions: 2, deletions: 1, binary: false },
    {
      path: "new-name.txt",
      oldPath: "old-name.txt",
      status: "renamed",
      additions: 0,
      deletions: 0,
      binary: false,
    },
  ]);

  expect(await workspaces.fileDiff(workspace.id, "kept.txt")).toEqual({
    path: "kept.txt",
    original: "one\ntwo\nthree\n",
    modified: "one\nTWO\nthree\nfour\n",
    unshown: null,
  });
  expect(await workspaces.fileDiff(workspace.id, "fresh.txt")).toMatchObject({ original: null });
  expect(await workspaces.fileDiff(workspace.id, "gone.txt")).toMatchObject({ modified: null });
  await expect(workspaces.fileDiff(workspace.id, "../outside.txt")).rejects.toThrow(
    /didn't change/,
  );
});

test("changes are measured from the fork point, not the base branch's tip", async () => {
  const workspace = await openWorkspace();
  await writeFile(join(repo, "elsewhere.txt"), "landed by someone else\n");
  await git(repo, "add", "elsewhere.txt");
  await git(repo, "commit", "-m", "Elsewhere");
  expect((await workspaces.changes(workspace.id)).files).toEqual([]);
});
