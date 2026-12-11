import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Workspace, WorkspaceState } from "@loom/contract";
import { afterEach, beforeEach, expect, test } from "vitest";
import { fakeAdapter } from "../agents/fake/fake-adapter.ts";
import { openStores, type Stores } from "../db/stores.ts";
import { Projects } from "../projects/projects.ts";
import { Sessions } from "../sessions/sessions.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { Worktrees } from "../worktrees/worktrees.ts";
import { WorkspaceError, Workspaces } from "./workspaces.ts";

let dataDir: string;
let repoDir: string;
let repo: string;
let root: string;
let stores: Stores;
let projects: Projects;
let projectId: string;
let sessions: Sessions;
let worktrees: Worktrees;
let workspaces: Workspaces;

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-workspaces-"));
  root = join(realpathSync.native(mkdtempSync(join(tmpdir(), "loom-root-"))), "worktrees");
  stores = openStores(dataDir);
  projects = new Projects(stores.db);
  repo = await makeRepo("shop");
  repoDir = dirname(repo);
  projectId = (await projects.add(repo)).id;
  sessions = new Sessions({
    db: stores.db,
    projects,
    adapter: fakeAdapter({ chunkDelayMs: 1 }),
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

/** Waits until the workspace is in one of `states`. */
async function until(id: string, ...states: WorkspaceState[]): Promise<Workspace> {
  for (let i = 0; i < 500; i += 1) {
    const workspace = workspaces.get(id)!;
    if (states.includes(workspace.state)) return workspace;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Workspace stayed ${workspaces.get(id)!.state}, not ${states.join(" or ")}`);
}

async function sessionIdle(id: string): Promise<void> {
  for (let i = 0; i < 500; i += 1) {
    if (sessions.get(id)?.state === "idle" && sessions.get(id)?.lastTurn) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Session ${id} stayed ${sessions.get(id)?.state}`);
}

test("a new workspace gets a Worktree, then a Session working in it on the first message", async () => {
  const created = workspaces.create({ projectId, text: "Make the checkout faster\nwith details" });
  expect(created).toMatchObject({ title: "Make the checkout faster", state: "creating" });

  const open = await until(created.id, "open");
  expect(open.worktree).toMatchObject({
    path: join(root, projectId, "make-the-checkout-faster"),
    branch: "loom/make-the-checkout-faster",
    baseBranch: "main",
  });
  const session = sessions.get(open.sessionId!)!;
  expect(session).toMatchObject({ workspaceId: created.id, title: "Make the checkout faster" });
  await sessionIdle(session.id);
});

test("two workspaces run side by side in one Project without touching each other's files", async () => {
  const one = workspaces.create({
    projectId,
    text: "write shared.txt from workspace one",
    permissionMode: "full-access",
  });
  const two = workspaces.create({
    projectId,
    text: "write shared.txt from workspace two",
    permissionMode: "full-access",
  });
  const [a, b] = await Promise.all([until(one.id, "open"), until(two.id, "open")]);
  await Promise.all([sessionIdle(a.sessionId!), sessionIdle(b.sessionId!)]);

  expect(a.worktree!.path).not.toBe(b.worktree!.path);
  expect(readFileSync(join(a.worktree!.path, "shared.txt"), "utf8")).toBe("from workspace one\n");
  expect(readFileSync(join(b.worktree!.path, "shared.txt"), "utf8")).toBe("from workspace two\n");
  expect(existsSync(join(repo, "shared.txt"))).toBe(false);
});

test("the first message waits for setup, whose output streams on the workspace", async () => {
  projects.update({ id: projectId, setupCommand: "echo installing && echo ready> setup-done.txt" });
  const created = workspaces.create({ projectId, text: "hello" });

  const events: unknown[] = [];
  const abort = new AbortController();
  const following = (async () => {
    for await (const event of workspaces.follow(created.id, undefined, abort.signal)) {
      events.push(event);
    }
  })();
  const open = await until(created.id, "open");
  abort.abort();
  await following;

  expect(open.setup).toMatchObject({ kind: "setup", state: "passed", exitCode: 0 });
  expect(open.setup!.output).toContain("installing");
  const printed = events
    .flatMap((event) => {
      const e = event as { type: string; data?: { type: string; text?: string } };
      return e.type === "delta" && e.data?.type === "output" ? [e.data.text] : [];
    })
    .join("");
  expect(printed).toContain("installing");
  expect(existsSync(join(open.worktree!.path, "setup-done.txt"))).toBe(true);
});

test("a failed setup holds the workspace until the person retries or starts anyway", async () => {
  projects.update({ id: projectId, setupCommand: "exit 4" });
  const created = workspaces.create({ projectId, text: "hello" });
  const failed = await until(created.id, "setup-failed");
  expect(failed).toMatchObject({ lastError: "Setup failed with exit code 4.", sessionId: null });
  expect(failed.setup).toMatchObject({ state: "failed", exitCode: 4 });

  projects.update({ id: projectId, setupCommand: "echo fixed" });
  workspaces.retrySetup(created.id);
  expect((await until(created.id, "open")).setup).toMatchObject({ state: "passed" });

  projects.update({ id: projectId, setupCommand: "exit 1" });
  const second = workspaces.create({ projectId, text: "another" });
  await until(second.id, "setup-failed");
  workspaces.startAnyway(second.id);
  expect((await until(second.id, "open")).sessionId).not.toBeNull();
});

test("closing stops the Session, removes the Worktree, and keeps unmerged work", async () => {
  const created = workspaces.create({
    projectId,
    text: "write feature.txt work",
    permissionMode: "full-access",
  });
  const open = await until(created.id, "open");
  await sessionIdle(open.sessionId!);

  // The file is uncommitted: closing refuses, and the workspace stays open.
  await expect(workspaces.close(created.id)).rejects.toThrow(WorkspaceError);
  expect(workspaces.get(created.id)!.state).toBe("open");

  const closed = await workspaces.close(created.id, { discard: true });
  expect(closed.state).toBe("closed");
  expect(closed.worktree!.branchKept).toBe(false);
  expect(existsSync(open.worktree!.path)).toBe(false);

  // The Transcript stays, but the Session takes no more messages.
  const after = await sessions.send(open.sessionId!, "hello");
  expect(after.lastTurn).toMatchObject({ verdict: "failure" });
  expect(after.lastTurn!.error).toMatch(/workspace is closed/);
});

test("a workspace whose branch has commits keeps its branch when closed", async () => {
  const created = workspaces.create({ projectId, text: "hello" });
  const open = await until(created.id, "open");
  await writeFile(join(open.worktree!.path, "kept.txt"), "kept\n");
  const { runGit } = await import("../git/git-runner.ts");
  const git = (...args: string[]) =>
    runGit(["-c", "user.name=T", "-c", "user.email=t@t.invalid", ...args], {
      cwd: open.worktree!.path,
      kind: "write",
    });
  await git("add", "kept.txt");
  await git("commit", "-m", "Keep");

  const closed = await workspaces.close(created.id);
  expect(closed.worktree!.branchKept).toBe(true);
});

test("after a restart, workspaces cut off settle with their Worktrees", async () => {
  const settingUp = workspaces.create({ projectId, text: "one" });
  await until(settingUp.id, "open");
  stores.db.write((tx) =>
    tx.run("UPDATE workspaces SET state = 'setting-up' WHERE id = ?", settingUp.id),
  );
  const creating = workspaces.create({ projectId, text: "two" });
  await until(creating.id, "open");
  stores.db.write((tx) => {
    tx.run("UPDATE workspaces SET state = 'creating' WHERE id = ?", creating.id);
    tx.run(
      "UPDATE worktrees SET state = 'creating' WHERE id = (SELECT worktree_id FROM workspaces WHERE id = ?)",
      creating.id,
    );
  });

  await new Workspaces({ db: stores.db, projects, sessions, worktrees }).recover();
  expect(workspaces.get(settingUp.id)).toMatchObject({ state: "setup-failed" });
  expect(workspaces.get(creating.id)).toMatchObject({ state: "failed" });
});
