import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { callerAllowed, contract, type Task } from "@loom/contract";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fakeAdapter } from "../agents/fake/fake-adapter.ts";
import { openStores, type Stores } from "../db/stores.ts";
import { runGit } from "../git/git-runner.ts";
import { Projects } from "../projects/projects.ts";
import { Sessions } from "../sessions/sessions.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { Worktrees } from "../worktrees/worktrees.ts";
import { Tasks } from "./tasks.ts";

// Each test makes a repository and its origin and lands through a dozen git
// calls: about 3.5 s on a Windows runner, and past 5 s on a busy one, where a
// timed-out setup then ran into the next test's (CI run 48634437895).
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let dataDir: string;
let repoDir: string;
let repo: string;
let origin: string;
let root: string;
let stores: Stores;
let projects: Projects;
let sessions: Sessions;
let tasks: Tasks;
let projectId: string;

const git = async (cwd: string, ...args: string[]) =>
  (
    await runGit(["-c", "user.name=T", "-c", "user.email=t@t.invalid", ...args], {
      cwd,
      kind: "write",
    })
  ).stdout.trim();

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-land-"));
  root = join(realpathSync.native(mkdtempSync(join(tmpdir(), "loom-root-"))), "worktrees");
  stores = openStores(dataDir);
  projects = new Projects(stores.db);
  repo = await makeRepo("shop");
  repoDir = dirname(repo);
  await writeFile(join(repo, "shared.txt"), "one\ntwo\nthree\n");
  await git(repo, "add", "shared.txt");
  await git(repo, "commit", "-m", "Shared");
  origin = join(repoDir, "origin.git");
  await git(repoDir, "clone", "--bare", repo, origin);
  await git(repo, "remote", "add", "origin", origin);
  await git(repo, "fetch", "origin");
  // The task's commits and the squash commits use this identity.
  await git(repo, "config", "user.name", "Loom Test");
  await git(repo, "config", "user.email", "test@loom.invalid");
  projectId = (await projects.add(repo)).id;
  sessions = new Sessions({
    db: stores.db,
    projects,
    adapter: fakeAdapter({ chunkDelayMs: 1 }),
    flushMs: 5,
  });
  const worktrees = new Worktrees({ db: stores.db, projects, root: () => root });
  tasks = new Tasks({ db: stores.db, projects, sessions, worktrees });
});
afterEach(async () => {
  delete process.env.LOOM_FAKE_GH;
  delete process.env.LOOM_FAKE_GH_STATE;
  await sessions.close();
  stores.close();
  for (const dir of [dataDir, repoDir, dirname(root)]) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A file's text with LF line ends: git may write CRLF here (core.autocrlf). */
function readText(path: string): string {
  return readFileSync(path, "utf8").replaceAll("\r\n", "\n");
}

async function poll<T>(read: () => T | undefined, what: string): Promise<T> {
  for (let i = 0; i < 1000; i += 1) {
    const value = read();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

/** Opens a task that wrote `file` (uncommitted), with its agent idle. */
async function taskThatWrote(file: string, text: string): Promise<Task> {
  const created = tasks.create({
    projectId,
    text: `write ${file} ${text}`,
    permissionMode: "full-access",
  });
  return poll(() => {
    const task = tasks.get(created.id)!;
    const session = task.sessionId ? sessions.get(task.sessionId) : undefined;
    return task.state === "open" && session?.state === "idle" && session.lastTurn
      ? task
      : undefined;
  }, "the task to open");
}

async function passCheck(task: Task): Promise<void> {
  await tasks.runCheck(task.id);
  await poll(() => (tasks.get(task.id)!.check?.state === "passed" ? true : undefined), "check");
}

test("landing needs a green check, or the person's stated override", async () => {
  const task = await taskThatWrote("feature.txt", "new feature");
  await expect(tasks.land(task.id, { route: "local" })).rejects.toThrow(
    /no check command.*override/,
  );
  expect(tasks.get(task.id)!.state).toBe("open");

  projects.update({ id: projectId, checkCommand: "exit 1" });
  await tasks.runCheck(task.id);
  await poll(() => (tasks.get(task.id)!.check?.state === "failed" ? true : undefined), "check");
  await expect(tasks.land(task.id, { route: "local" })).rejects.toThrow(/didn't pass/);

  projects.update({ id: projectId, checkCommand: "echo ok" });
  await passCheck(task);
  await writeFile(join(task.worktree!.path, "feature.txt"), "changed after the check\n");
  await expect(tasks.land(task.id, { route: "local" })).rejects.toThrow(/changed since the check/);

  const landed = await tasks.land(task.id, {
    route: "local",
    checkOverride: "The change after the check is only a comment.",
  });
  expect(landed.landing).toMatchObject({
    route: "local",
    checkOverride: "The change after the check is only a comment.",
    prUrl: null,
  });
});

test("a task lands locally as one squash commit, then closes and deletes its branch", async () => {
  projects.update({ id: projectId, checkCommand: "echo ok" });
  const task = await taskThatWrote("feature.txt", "new feature");
  await passCheck(task);
  const before = await git(repo, "rev-parse", "main");

  const landed = await tasks.land(task.id, { route: "local" });
  expect(landed.state).toBe("closed");
  expect(landed.worktree!.branchKept).toBe(false);
  expect(landed.landing!.commit).toBe(await git(repo, "rev-parse", "main"));

  // One commit on main, titled after the task, with the task's file.
  expect(await git(repo, "rev-list", "--count", `${before}..main`)).toBe("1");
  expect(await git(repo, "log", "-1", "--format=%s", "main")).toBe("write feature.txt new feature");
  // main is checked out in the Project's folder, so its files moved too.
  expect(readText(join(repo, "feature.txt"))).toBe("new feature\n");
  expect(await git(repo, "status", "--porcelain")).toBe("");
  expect(existsSync(task.worktree!.path)).toBe(false);
  await expect(git(repo, "rev-parse", "--verify", task.worktree!.branch)).rejects.toThrow(
    /exited with/,
  );
});

test("landing keeps the person's own uncommitted work in the main checkout", async () => {
  const task = await taskThatWrote("feature.txt", "new feature");
  await writeFile(join(repo, "mine.txt"), "the person's draft\n");
  await tasks.land(task.id, { route: "local", checkOverride: "Trying it out." });
  expect(readText(join(repo, "mine.txt"))).toBe("the person's draft\n");
  expect(readText(join(repo, "feature.txt"))).toBe("new feature\n");
});

test("when the base branch isn't checked out, landing moves only the branch", async () => {
  await git(repo, "switch", "-c", "elsewhere");
  const task = await taskThatWrote("feature.txt", "new feature");
  await tasks.land(task.id, { route: "local", checkOverride: "No check in this test." });
  expect(await git(repo, "show", "main:feature.txt")).toBe("new feature");
  expect(existsSync(join(repo, "feature.txt"))).toBe(false);
});

test("a change that conflicts with the base branch is refused, naming the file", async () => {
  const task = await taskThatWrote("shared.txt", "the task's version");
  await writeFile(join(repo, "shared.txt"), "someone else's version\n");
  await git(repo, "commit", "-am", "Meanwhile on main");

  await expect(
    tasks.land(task.id, { route: "local", checkOverride: "No check in this test." }),
  ).rejects.toThrow(/conflicts with main in shared\.txt/);
  expect(tasks.get(task.id)).toMatchObject({ state: "open", landing: null });
});

test("a task lands through a pull request, and the local base branch catches up", async () => {
  useFakeGh();
  const task = await taskThatWrote("feature.txt", "via a pull request");
  const landed = await tasks.land(task.id, { route: "pr", checkOverride: "No check here." });

  expect(landed.state).toBe("closed");
  expect(landed.landing).toMatchObject({
    route: "pr",
    prUrl: "https://github.invalid/loom/shop/pull/1",
    note: null,
  });
  expect(await git(origin, "log", "-1", "--format=%s", "main")).toBe(
    "write feature.txt via a pull request",
  );
  expect(await git(repo, "rev-parse", "main")).toBe(landed.landing!.commit);
  expect(readText(join(repo, "feature.txt"))).toBe("via a pull request\n");
  expect(landed.worktree!.branchKept).toBe(false);
});

test("a pull request is refused while the task started from commits origin lacks", async () => {
  const state = useFakeGh();
  // Landed here earlier and never pushed: origin's main is behind.
  writeFileSync(join(repo, "local.txt"), "only here\n");
  await git(repo, "add", "local.txt");
  await git(repo, "commit", "-m", "an earlier landing, not pushed");
  const task = await taskThatWrote("feature.txt", "on top");

  await expect(
    tasks.land(task.id, { route: "pr", checkOverride: "No check here." }),
  ).rejects.toThrow(
    "This task started from 1 commit on main that origin doesn't have, and a pull request would carry it along. Push main first (git push origin main), then land again, or choose Merge here.",
  );
  expect(tasks.get(task.id)).toMatchObject({ state: "open", landing: null });
  expect(await git(origin, "branch", "--list", task.worktree!.branch)).toBe("");
  expect(existsSync(state)).toBe(false);

  // Once main is pushed, the same task lands with only its own change.
  await git(repo, "push", "origin", "main");
  const landed = await tasks.land(task.id, { route: "pr", checkOverride: "No check here." });
  expect(landed.state).toBe("closed");
  const changed = await git(origin, "show", "--name-only", "--format=", "main");
  expect(changed.split("\n")).toEqual(["feature.txt"]);
});

test("the person's commit title names the squash commit and the pull request", async () => {
  useFakeGh();
  const task = await taskThatWrote("feature.txt", "titled");
  await tasks.land(task.id, {
    route: "pr",
    checkOverride: "No check here.",
    title: "Add the feature file",
  });
  expect(await git(origin, "log", "-1", "--format=%s", "main")).toBe("Add the feature file");
});

test("an open pull request from the task's branch is used, not a second one", async () => {
  const state = useFakeGh();
  const task = await taskThatWrote("feature.txt", "again");
  writeFileSync(
    state,
    JSON.stringify([
      {
        number: 7,
        url: "https://github.invalid/loom/shop/pull/7",
        head: task.worktree!.branch,
        base: "main",
        title: "Opened earlier",
        state: "open",
        mergeCommit: null,
      },
    ]),
  );
  const landed = await tasks.land(task.id, { route: "pr", checkOverride: "No check here." });
  expect(landed.landing!.prUrl).toBe("https://github.invalid/loom/shop/pull/7");
  expect(JSON.parse(readFileSync(state, "utf8"))).toHaveLength(1);
});

test("only a person may land: the contract refuses agents", () => {
  const meta = contract.task.land["~orpc"].meta;
  expect(callerAllowed(meta, "person")).toBe(true);
  expect(callerAllowed(meta, "agent")).toBe(false);
});

/** Points runGh at the stand-in gh. Returns its state file. */
function useFakeGh(): string {
  const state = join(repoDir, "fake-gh.json");
  process.env.LOOM_FAKE_GH = fileURLToPath(new URL("../testing/fake-gh.ts", import.meta.url));
  process.env.LOOM_FAKE_GH_STATE = state;
  return state;
}
