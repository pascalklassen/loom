import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Workspace } from "@loom/contract";
import { afterEach, beforeEach, expect, test } from "vitest";
import { fakeAdapter } from "../agents/fake/fake-adapter.ts";
import { openStores, type Stores } from "../db/stores.ts";
import { Projects } from "../projects/projects.ts";
import { Sessions } from "../sessions/sessions.ts";
import { messagesWith } from "../testing/message-attachments.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { workingTreeHash, Worktrees } from "../worktrees/worktrees.ts";
import { checkMessage, Workspaces } from "./workspaces.ts";

let dataDir: string;
let repoDir: string;
let root: string;
let stores: Stores;
let projects: Projects;
let sessions: Sessions;
let worktrees: Worktrees;
let workspaces: Workspaces;
let projectId: string;

/** Prints an early error, then 300 lines, then exits 2. */
// process.exitCode, not process.exit(): on POSIX, Node writes to a pipe
// asynchronously, and exit() would drop the lines not yet written.
const failingCheck =
  "node -e \"console.log('error TS2304: early trouble');for(let i=1;i<=300;i++)console.log('line '+i);process.exitCode=2\"";

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-check-"));
  root = join(realpathSync.native(mkdtempSync(join(tmpdir(), "loom-root-"))), "worktrees");
  stores = openStores(dataDir);
  projects = new Projects(stores.db);
  const repo = await makeRepo("shop");
  repoDir = dirname(repo);
  projectId = (await projects.add({ path: repo })).id;
  sessions = new Sessions({
    db: stores.db,
    projects,
    adapter: fakeAdapter({ chunkDelayMs: 1 }),
    emptyFolder: dataDir,
    messages: messagesWith(dataDir),
    flushMs: 5,
  });
  worktrees = new Worktrees({ db: stores.db, projects, root: () => root });
  workspaces = new Workspaces({ db: stores.db, projects, sessions, worktrees });
});
afterEach(async () => {
  await sessions.close();
  stores.close();
  for (const dir of [dataDir, repoDir, dirname(root)]) {
    rmSync(dir, { recursive: true, force: true });
  }
});

async function poll<T>(read: () => T | undefined, what: string): Promise<T> {
  for (let i = 0; i < 1000; i += 1) {
    const value = read();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

async function openWorkspace(): Promise<Workspace> {
  const created = workspaces.create({ projectId, text: "hello" });
  return poll(() => {
    const workspace = workspaces.get(created.id)!;
    const session = workspace.sessionId ? sessions.get(workspace.sessionId) : undefined;
    return workspace.state === "open" && session?.state === "idle" && session.lastTurn
      ? workspace
      : undefined;
  }, "the Workspace to open");
}

const checkEnded = (id: string) =>
  poll(() => {
    const check = workspaces.get(id)!.check;
    return check && check.state !== "running" ? check : undefined;
  }, "the check to end");

test("a failing check stores its trimmed tail, and sending it gives the tail to the Session", async () => {
  projects.update({ id: projectId, checkCommand: failingCheck });
  const workspace = await openWorkspace();

  const started = await workspaces.runCheck(workspace.id);
  expect(started.check).toMatchObject({ kind: "check", state: "running" });
  const check = await checkEnded(workspace.id);
  expect(check).toMatchObject({ state: "failed", exitCode: 2 });
  const lines = check.output.split("\n");
  expect(lines.slice(0, 3)).toEqual([
    "error TS2304: early trouble",
    "… 200 lines left out",
    "line 201",
  ]);
  expect(lines.at(-1)).toBe("line 300");

  await workspaces.sendCheck(workspace.id);
  const sent = await poll(() => {
    const message = lastUserMessage(workspace.sessionId!);
    return message?.includes("check") ? message : undefined;
  }, "the check message");
  expect(sent).toContain("`node -e");
  expect(sent).toContain("failed with exit code 2");
  expect(sent).toContain("error TS2304: early trouble\n… 200 lines left out\nline 201");
});

test("a check records the tree of the files it checked, committed or not", async () => {
  projects.update({ id: projectId, checkCommand: "echo ok" });
  const workspace = await openWorkspace();
  await writeFile(join(workspace.worktree!.path, "draft.txt"), "uncommitted\n");
  await workspaces.runCheck(workspace.id);
  expect(await checkEnded(workspace.id)).toMatchObject({ state: "passed" });

  const run = worktrees.lastRun(worktrees.list()[0]!.id, "check")!;
  expect(run.tree).toBe(await workingTreeHash(workspace.worktree!.path));
  // The Worktree's own index is untouched: the file is still untracked.
  expect(await worktrees.uncommittedChanges(worktrees.list()[0]!.id)).toEqual(["draft.txt"]);

  await writeFile(join(workspace.worktree!.path, "draft.txt"), "changed again\n");
  expect(await workingTreeHash(workspace.worktree!.path)).not.toBe(run.tree);
});

test("a running check can be stopped, and only one runs at a time", async () => {
  projects.update({ id: projectId, checkCommand: 'node -e "setTimeout(() => {}, 60000)"' });
  const workspace = await openWorkspace();
  await workspaces.runCheck(workspace.id);
  await expect(workspaces.runCheck(workspace.id)).rejects.toThrow(/already running/);
  workspaces.stopCheck(workspace.id);
  expect(await checkEnded(workspace.id)).toMatchObject({ state: "stopped" });
});

test("a Project without a check command can't be checked", async () => {
  const workspace = await openWorkspace();
  await expect(workspaces.runCheck(workspace.id)).rejects.toThrow(/no check command/);
});

test("the message fences output that contains backticks", () => {
  const message = checkMessage({
    id: "00000000-0000-4000-8000-000000000000",
    kind: "check",
    command: "pnpm check",
    state: "failed",
    exitCode: 1,
    output: "```\nnot a fence\n```",
    startedAt: 0,
    endedAt: 1,
  });
  expect(message).toContain("````\n```\nnot a fence\n```\n````");
});

function lastUserMessage(sessionId: string): string | undefined {
  const rows = stores.db.all<{ event: string }>(
    "SELECT event FROM transcript_entries WHERE session_id = ? AND type = 'user-message' ORDER BY seq DESC LIMIT 1",
    sessionId,
  );
  return rows[0] ? (JSON.parse(rows[0].event) as { text: string }).text : undefined;
}
