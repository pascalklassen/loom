import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Workspace, WorkspaceState } from "@loom/contract";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fakeAdapter } from "../agents/fake/fake-adapter.ts";
import { openStores, type Stores } from "../db/stores.ts";
import { watchCheckout, type WatchCheckout } from "../files/checkout-watcher.ts";
import { watcherBindingPath } from "../files/native-watcher.ts";
import { WatcherHost } from "../files/watcher-host.ts";
import { runGit } from "../git/git-runner.ts";
import { Projects } from "../projects/projects.ts";
import { Sessions } from "../sessions/sessions.ts";
import { messagesWith } from "../testing/message-attachments.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { Worktrees } from "../worktrees/worktrees.ts";
import { WorkspaceError } from "./workspace-error.ts";
import { Workspaces } from "./workspaces.ts";

// Each test makes a repository, a Worktree and a Session through a dozen git
// calls and a fake agent: past 5 s on a busy Windows runner, where a test that
// timed out was still closing its Worktree when the cleanup removed the
// repository (EPERM; CI run 48995928501).
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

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
  projectId = (await projects.add({ path: repo })).id;
  sessions = new Sessions({
    db: stores.db,
    projects,
    adapter: fakeAdapter({ chunkDelayMs: 1 }),
    emptyFolder: dataDir,
    messages: messagesWith(dataDir),
    flushMs: 5,
  });
  worktrees = new Worktrees({
    db: stores.db,
    projects,
    root: () => root,
    branchPrefix: async () => "ada",
  });
  workspaces = new Workspaces({ db: stores.db, projects, sessions, worktrees });
});
afterEach(async () => {
  // A watch still holds its Worktree's folder on Windows until it has stopped.
  await workspaces.stopWatching();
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

test("a new Workspace gets a Worktree, then a Session working in it on the first message", async () => {
  const created = workspaces.create({ projectId, text: "Make the checkout faster\nwith details" });
  expect(created).toMatchObject({ title: "Make the checkout faster", state: "creating" });

  const open = await until(created.id, "open");
  expect(open.worktree).toMatchObject({
    path: join(root, projectId, "make-the-checkout-faster"),
    branch: "ada/make-the-checkout-faster",
    baseBranch: "main",
  });
  const session = sessions.get(open.sessionId!)!;
  expect(session).toMatchObject({ workspaceId: created.id, title: "Make the checkout faster" });
  await sessionIdle(session.id);
});

test("a Workspace made from a name opens with no Session, for the person to work in", async () => {
  const created = workspaces.create({ projectId, name: "🐛 Fix login" });
  expect(created).toMatchObject({ title: "🐛 Fix login", state: "creating", source: null });

  const open = await until(created.id, "open");
  expect(open.sessionId).toBeNull();
  expect(open.worktree).toMatchObject({ branch: "ada/fix-login", baseBranch: "main" });
  expect(sessions.forWorkspace(created.id)).toEqual([]);
});

test("a name is the title, and the first message goes to the Session", async () => {
  const created = workspaces.create({ projectId, name: "Checkout", text: "Make it faster" });
  expect(created.title).toBe("Checkout");
  const open = await until(created.id, "open");
  expect(open.worktree!.branch).toBe("ada/checkout");
  await sessionIdle(open.sessionId!);
  expect(sessions.get(open.sessionId!)!.title).toBe("Checkout");
});

test("a Workspace on the person's branch works on it as it is, named after it", async () => {
  await runGit(["branch", "feature"], { cwd: repo, kind: "write" });
  const created = workspaces.create({ projectId, branch: "feature" });
  expect(created.title).toBe("feature");
  const open = await until(created.id, "open");
  expect(open.worktree).toMatchObject({ branch: "feature", baseBranch: "main" });
});

test("a Workspace can start from another base branch, and lands back on it", async () => {
  await runGit(["branch", "release"], { cwd: repo, kind: "write" });
  const created = workspaces.create({ projectId, name: "Hotfix", baseBranch: "release" });
  const open = await until(created.id, "open");
  expect(open.worktree).toMatchObject({ branch: "ada/hotfix", baseBranch: "release" });
});

test("with setup turned off, the Workspace opens without running it", async () => {
  projects.update({ id: projectId, setupCommand: "echo ran> setup-ran.txt" });
  const created = workspaces.create({ projectId, name: "Quick", runSetup: false });
  const open = await until(created.id, "open");
  expect(open.setup).toBeNull();
  expect(existsSync(join(open.worktree!.path, "setup-ran.txt"))).toBe(false);
});

test("Run setup runs it later in an open Workspace, which stays as it was", async () => {
  const created = workspaces.create({ projectId, name: "No setup", runSetup: false });
  await until(created.id, "open");
  expect(() => workspaces.runSetup(created.id)).toThrow(
    "The Project has no setup command. Set one in Project settings.",
  );

  projects.update({ id: projectId, setupCommand: "echo ran> setup-ran.txt" });
  workspaces.runSetup(created.id);
  const open = await until(created.id, "open");
  await vi.waitFor(() => expect(workspaces.get(created.id)!.setup?.state).toBe("passed"));
  expect(existsSync(join(open.worktree!.path, "setup-ran.txt"))).toBe(true);
  expect(sessions.forWorkspace(created.id)).toEqual([]);
});

test("Run setup never starts a second first Session", async () => {
  const created = workspaces.create({ projectId, text: "hello" });
  const open = await until(created.id, "open");
  await sessionIdle(open.sessionId!);
  projects.update({ id: projectId, setupCommand: "echo again" });
  workspaces.runSetup(created.id);
  await vi.waitFor(() => expect(workspaces.get(created.id)!.setup?.state).toBe("passed"));
  expect(await until(created.id, "open")).toMatchObject({ sessionId: open.sessionId });
  expect(sessions.forWorkspace(created.id)).toHaveLength(1);
});

test("a Workspace made from an issue is named after it and keeps it as its Source", async () => {
  const source = {
    kind: "issue" as const,
    number: 12,
    title: "Login fails on Safari",
    url: "https://github.com/ada/shop/issues/12",
  };
  const created = workspaces.create({ projectId, source });
  expect(created).toMatchObject({ title: "Login fails on Safari", source });
  const open = await until(created.id, "open");
  expect(open.worktree!.branch).toBe("ada/login-fails-on-safari");
  expect(workspaces.get(created.id)!.source).toEqual(source);
});

test("a Workspace the server can't make is refused before it exists, saying why", async () => {
  await runGit(["branch", "ada/taken"], { cwd: repo, kind: "write" });
  await expect(
    workspaces.assertMakeable({ projectId, name: "x", branchName: "ada/taken" }),
  ).rejects.toThrow("There's already a branch ada/taken");
  await expect(workspaces.assertMakeable({ projectId, branch: "main" })).rejects.toThrow(
    "main is checked out in the Main checkout",
  );
  await expect(workspaces.assertMakeable({ projectId, branch: "nowhere" })).rejects.toThrow(
    "There's no branch nowhere",
  );
  await expect(
    workspaces.assertMakeable({ projectId, name: "x", baseBranch: "nope" }),
  ).rejects.toThrow("shop has no branch `nope` to start from");
  await expect(workspaces.assertMakeable({ projectId, name: "Fine" })).resolves.toBeUndefined();
  expect(workspaces.list()).toEqual([]);
});

test("two workspaces run side by side in one Project without touching each other's files", async () => {
  const one = workspaces.create({
    projectId,
    text: "write shared.txt from Workspace one",
    permissionMode: "full-access",
  });
  const two = workspaces.create({
    projectId,
    text: "write shared.txt from Workspace two",
    permissionMode: "full-access",
  });
  const [a, b] = await Promise.all([until(one.id, "open"), until(two.id, "open")]);
  await Promise.all([sessionIdle(a.sessionId!), sessionIdle(b.sessionId!)]);

  expect(a.worktree!.path).not.toBe(b.worktree!.path);
  expect(readFileSync(join(a.worktree!.path, "shared.txt"), "utf8")).toBe("from Workspace one\n");
  expect(readFileSync(join(b.worktree!.path, "shared.txt"), "utf8")).toBe("from Workspace two\n");
  expect(existsSync(join(repo, "shared.txt"))).toBe(false);
});

test("the first message waits for setup, whose output streams on the Workspace", async () => {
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

test("a failed setup holds the Workspace until the person retries or starts anyway", async () => {
  projects.update({ id: projectId, setupCommand: "exit 4" });
  const created = workspaces.create({ projectId, text: "hello" });
  const failed = await until(created.id, "setup-failed");
  expect(failed).toMatchObject({ lastError: "Setup failed with exit code 4.", sessionId: null });
  expect(failed.setup).toMatchObject({ state: "failed", exitCode: 4 });
  // Its first message waits until setup is done; one made without a message has none.
  expect(failed.firstMessageWaits).toBe(true);
  const byHand = workspaces.create({ projectId, name: "By hand" });
  expect((await until(byHand.id, "setup-failed")).firstMessageWaits).toBeUndefined();

  projects.update({ id: projectId, setupCommand: "echo fixed" });
  workspaces.retrySetup(created.id);
  const started = await until(created.id, "open");
  expect(started.setup).toMatchObject({ state: "passed" });
  expect(started.firstMessageWaits).toBeUndefined();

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
  const before = sessions.get(open.sessionId!);
  await expect(sessions.send(open.sessionId!, "hello")).rejects.toThrow(/Workspace is closed/);
  expect(sessions.get(open.sessionId!)).toEqual(before);
});

test("closing stops every Session of the Workspace first", async () => {
  const created = workspaces.create({ projectId, text: "hello" });
  const open = await until(created.id, "open");
  await sessionIdle(open.sessionId!);
  const second = await workspaces.startSession(created.id, { text: "hello again" });
  expect(workspaces.get(created.id)!.sessionId).toBe(second.id);
  await sessionIdle(second.id);
  // The first thread, no longer the current one, is mid-turn as the workspace closes.
  await sessions.send(open.sessionId!, "hang on");
  expect(sessions.get(open.sessionId!)!.state).toBe("working");

  const closed = await workspaces.close(created.id, { discard: true });
  expect(closed.state).toBe("closed");
  expect(existsSync(open.worktree!.path)).toBe(false);
  expect(workspaces.sessions(created.id).map((session) => session.state)).toEqual(["idle", "idle"]);
  expect(sessions.get(open.sessionId!)!.lastTurn).toMatchObject({ verdict: "cancelled" });
});

test("a Workspace whose branch has commits keeps its branch when closed", async () => {
  const created = workspaces.create({ projectId, text: "hello" });
  const open = await until(created.id, "open");
  await writeFile(join(open.worktree!.path, "kept.txt"), "kept\n");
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

/** The refusal's code, or the call's success. */
async function refusalOf(call: () => unknown): Promise<string | undefined> {
  try {
    await call();
    return undefined;
  } catch (error) {
    if (!(error instanceof WorkspaceError)) throw error;
    return error.refusal;
  }
}

test("every Workspace procedure refuses with the lifecycle's reason", async () => {
  projects.update({ id: projectId, setupCommand: "exit 4" });
  const unstarted = workspaces.create({ projectId, text: "unstarted" });
  await until(unstarted.id, "setup-failed");
  expect({
    stopCheck: await refusalOf(() => workspaces.stopCheck(unstarted.id)),
    sendCheck: await refusalOf(() => workspaces.sendCheck(unstarted.id)),
    land: await refusalOf(() => workspaces.land(unstarted.id, { route: "local" })),
    stage: await refusalOf(() => workspaces.stage(unstarted.id, "all")),
    commit: await refusalOf(() => workspaces.commit(unstarted.id, "Commit")),
    draftMessage: await refusalOf(() => workspaces.draftMessage(unstarted.id)),
  }).toEqual({
    stopCheck: "not-ready",
    sendCheck: "agent-not-started",
    land: "not-ready",
    stage: "not-ready",
    commit: "not-ready",
    draftMessage: "not-ready",
  });

  projects.update({ id: projectId, setupCommand: null });
  const open = workspaces.create({ projectId, text: "open" });
  await until(open.id, "open");
  expect({
    retrySetup: await refusalOf(() => workspaces.retrySetup(open.id)),
    startAnyway: await refusalOf(() => workspaces.startAnyway(open.id)),
    sendCheck: await refusalOf(() => workspaces.sendCheck(open.id)),
  }).toEqual({
    retrySetup: "not-ready",
    startAnyway: "not-ready",
    sendCheck: "no-failed-check",
  });

  await workspaces.close(open.id, { discard: true });
  const ended = await Promise.all(
    [
      () => workspaces.changes(open.id),
      () => workspaces.fileDiff(open.id, "README.md"),
      async () => workspaces.worktreePath(open.id),
      () => workspaces.runCheck(open.id),
      () => workspaces.stopCheck(open.id),
      () => workspaces.sendCheck(open.id),
      () => workspaces.land(open.id, { route: "local" }),
      () => workspaces.close(open.id),
      () => workspaces.retrySetup(open.id),
      () => workspaces.startAnyway(open.id),
      () => workspaces.gitStatus(open.id),
      () => workspaces.gitDiff(open.id, "README.md", "unstaged"),
      () => workspaces.stage(open.id, "all"),
      () => workspaces.unstage(open.id, "all"),
      () => workspaces.commit(open.id, "Commit"),
      () => workspaces.recentCommits(open.id),
      () => workspaces.draftMessage(open.id),
    ].map(refusalOf),
  );
  expect(new Set(ended)).toEqual(new Set(["workspace-ended"]));
});

test("closing refuses uncommitted changes by their code, and waits for a landing", async () => {
  const created = workspaces.create({
    projectId,
    text: "write feature.txt work",
    permissionMode: "full-access",
  });
  const open = await until(created.id, "open");
  await sessionIdle(open.sessionId!);
  expect(await refusalOf(() => workspaces.close(created.id))).toBe("uncommitted-changes");

  stores.db.write((tx) =>
    tx.run("UPDATE workspaces SET state = 'landing' WHERE id = ?", created.id),
  );
  expect(await refusalOf(() => workspaces.close(created.id))).toBe("in-progress");
});

test("after a restart, a landing goes back to open and a cut-off close can be retried", async () => {
  const landing = workspaces.create({ projectId, text: "landing" });
  await until(landing.id, "open");
  const closing = workspaces.create({ projectId, text: "closing" });
  await until(closing.id, "open");
  stores.db.write((tx) => {
    tx.run("UPDATE workspaces SET state = 'landing' WHERE id = ?", landing.id);
    tx.run("UPDATE workspaces SET state = 'closing' WHERE id = ?", closing.id);
  });

  await new Workspaces({ db: stores.db, projects, sessions, worktrees }).recover();
  expect(workspaces.get(landing.id)).toMatchObject({
    state: "open",
    lastError: expect.stringMatching(/stopped while landing/),
  });
  expect(workspaces.get(closing.id)).toMatchObject({
    state: "close-failed",
    lastError: expect.stringMatching(/stopped while closing/),
  });

  // Nothing was removed yet: Close removes it now.
  expect((await workspaces.close(closing.id)).state).toBe("closed");
});

test("a Worktree is watched while its Workspace has subscribers, and no longer once closing", async () => {
  const log: string[] = [];
  const watched = new Workspaces({
    db: stores.db,
    projects,
    sessions,
    worktrees,
    watch: (path) => {
      log.push(`watch ${path}`);
      return {
        ready: Promise.resolve(),
        close: async () => {
          await new Promise((resolve) => setTimeout(resolve, 20));
          log.push(`unwatched, the Worktree ${existsSync(path) ? "is still there" : "is gone"}`);
        },
      };
    },
  });
  const created = watched.create({ projectId, text: "hello" });
  const open = await until(created.id, "open");
  // `until` reads `workspaces`, which shares the database with `watched`.
  expect(log).toEqual([]);

  const first = watched.follow(created.id, undefined);
  const second = watched.follow(created.id, undefined);
  await first.next();
  await second.next();
  expect(log).toEqual([`watch ${open.worktree!.path}`]);
  await first.return();
  expect(log).toHaveLength(1);
  await second.return();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(log).toEqual([`watch ${open.worktree!.path}`, "unwatched, the Worktree is still there"]);

  const again = watched.follow(created.id, undefined);
  await again.next();
  expect(log).toHaveLength(3);
  await sessionIdle(open.sessionId!);
  await watched.close(created.id, { discard: true });
  expect(log.at(-1)).toBe("unwatched, the Worktree is still there");
  expect(existsSync(open.worktree!.path)).toBe(false);
  await again.return();
});

test("once the watch is up, followers are told, so they read what changed before it afresh", async () => {
  let up: (() => void) | undefined;
  const watched = new Workspaces({
    db: stores.db,
    projects,
    sessions,
    worktrees,
    watch: () => ({
      ready: new Promise<void>((resolve) => (up = resolve)),
      close: async () => {},
    }),
  });
  const created = watched.create({ projectId, text: "hello" });
  const open = await until(created.id, "open");
  const follower = watched.follow(created.id, undefined);
  expect((await follower.next()).value).toMatchObject({ type: "snapshot" });

  // The agent writes while the watch is still starting: no event can say so.
  await writeFile(join(open.worktree!.path, "early.txt"), "early\n");
  up?.();
  // Other deltas, the Session's say, may come first.
  const told = async (): Promise<boolean> => {
    for (;;) {
      const event = await follower.next();
      if (event.done) return false;
      if (event.value.type === "delta" && event.value.data.type === "watching") return true;
    }
  };
  const timeout = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 2000));
  expect(await Promise.race([told(), timeout])).toBe(true);
  await follower.return();
  await sessionIdle(open.sessionId!);
  await watched.close(created.id, { discard: true });
});

test("a Worktree is watched only while its files may be read: not while setup runs", async () => {
  projects.update({
    id: projectId,
    setupCommand: 'node -e "setTimeout(() => {}, 1500)"',
  });
  const watching: string[] = [];
  const watched = new Workspaces({
    db: stores.db,
    projects,
    sessions,
    worktrees,
    watch: (path) => {
      watching.push(path);
      return { ready: Promise.resolve(), close: async () => {} };
    },
  });
  const created = watched.create({ projectId, text: "hello" });
  const follower = watched.follow(created.id, undefined);
  await follower.next();
  await until(created.id, "setting-up");
  expect(watching).toEqual([]);

  const open = await until(created.id, "open");
  expect(watching).toEqual([open.worktree!.path]);
  await follower.return();
  await sessionIdle(open.sessionId!);
  await watched.close(created.id, { discard: true });
});

test("a Worktree watched again waits until its last watch has stopped", async () => {
  const log: string[] = [];
  const watched = new Workspaces({
    db: stores.db,
    projects,
    sessions,
    worktrees,
    watch: () => {
      log.push("watch");
      return {
        ready: Promise.resolve(),
        close: async () => {
          log.push("stopping");
          await new Promise((resolve) => setTimeout(resolve, 50));
          log.push("stopped");
        },
      };
    },
  });
  const created = watched.create({ projectId, text: "hello" });
  const open = await until(created.id, "open");
  const first = watched.follow(created.id, undefined);
  await first.next();
  // The last follower goes and a new one comes at once, as a client resubscribing does.
  await first.return();
  const second = watched.follow(created.id, undefined);
  await second.next();
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(log).toEqual(["watch", "stopping", "stopped", "watch"]);
  await second.return();
  await sessionIdle(open.sessionId!);
  await watched.close(created.id, { discard: true });
});

test("Loom can stop while a Workspace is being made: it is settled at the next start", async () => {
  const created = workspaces.create({ projectId, name: "Cut off" });
  stores.close();
  // Its step goes on, with nowhere to write, and still ends without an error.
  await workspaces.stopCommands();

  stores = openStores(dataDir);
  const { db } = stores;
  projects = new Projects(db);
  worktrees = new Worktrees({ db, projects, root: () => root });
  const next = new Workspaces({ db, projects, sessions, worktrees });
  expect(next.get(created.id)!.state).toBe("creating");
  await next.recover();
  expect(next.get(created.id)!.state).toBe("failed");
});

/**
 * Watches as on Windows, in a process of its own, which ends by itself once
 * `too-much.txt` is written.
 */
async function watchThatEnds(): Promise<WatchCheckout> {
  const path = join(dataDir, "binding.cjs");
  await writeFile(
    path,
    `const real = require(${JSON.stringify(watcherBindingPath())});
exports.subscribe = (dir, callback, options) =>
  real.subscribe(dir, (error, events) => {
    if (events.some((event) => event.path.endsWith("too-much.txt"))) process.exit(1);
    callback(error, events);
  }, options);
`,
  );
  return (folder, onChanges, onGitChange, onLost) =>
    watchCheckout(folder, onChanges, onGitChange, onLost, { binding: new WatcherHost(path) });
}

test("a watch that ends by itself is started again, and followers read what changed meanwhile", async () => {
  const watched = new Workspaces({
    db: stores.db,
    projects,
    sessions,
    worktrees,
    watch: await watchThatEnds(),
  });
  const created = watched.create({ projectId, name: "Watched" });
  const open = await until(created.id, "open");
  const written = (name: string) => writeFile(join(open.worktree!.path, name), "words\n");
  const told: string[] = [];
  const leaving = new AbortController();
  const following = (async () => {
    for await (const event of watched.follow(created.id, undefined, leaving.signal)) {
      if (event.type !== "delta") continue;
      if (event.data.type === "watching") told.push("watching");
      if (event.data.type === "files") told.push(...event.data.changes.map(({ path }) => path));
    }
  })();
  await vi.waitFor(() => expect(told).toEqual(["watching"]), { timeout: 10_000 });

  await written("too-much.txt");
  await vi.waitFor(() => expect(told).toEqual(["watching", "watching"]), { timeout: 10_000 });
  await written("after.txt");
  await vi.waitFor(() => expect(told).toContain("after.txt"), { timeout: 10_000 });

  leaving.abort();
  await following;
  await watched.stopWatching();
});

test("a watch that can't last is started again ever later, and no more once nobody follows", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  try {
    let starts = 0;
    const watched = new Workspaces({
      db: stores.db,
      projects,
      sessions,
      worktrees,
      watch: (_root, _onChanges, _onGitChange, onLost) => {
        starts += 1;
        queueMicrotask(() => onLost?.());
        return { ready: Promise.resolve(), close: async () => {} };
      },
    });
    const created = watched.create({ projectId, name: "Watched" });
    await vi.waitFor(() => expect(watched.get(created.id)!.state).toBe("open"));
    const follower = watched.follow(created.id, undefined);
    await follower.next();
    const startsBy = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      return starts;
    };
    expect(await startsBy(0)).toBe(1);
    // After 1 second, then 2, then 4.
    expect(await startsBy(1000)).toBe(2);
    expect(await startsBy(1000)).toBe(2);
    expect(await startsBy(1000)).toBe(3);
    expect(await startsBy(4000)).toBe(4);
    await follower.return();
    expect(await startsBy(600_000)).toBe(4);
  } finally {
    vi.useRealTimers();
  }
});
