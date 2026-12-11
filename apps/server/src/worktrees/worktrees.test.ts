import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { openStores, type Stores } from "../db/stores.ts";
import { runGit } from "../git/git-runner.ts";
import { Projects } from "../projects/projects.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { slugFrom, WorktreeError, Worktrees } from "./worktrees.ts";

let dataDir: string;
let repoDir: string;
let repo: string;
let root: string;
let stores: Stores;
let projects: Projects;
let projectId: string;
let worktrees: Worktrees;

const identity = ["-c", "user.name=Loom Test", "-c", "user.email=test@loom.invalid"];
const git = (cwd: string, ...args: string[]) =>
  runGit([...identity, ...args], { cwd, kind: "write" }).then((r) => r.stdout.trim());

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-worktrees-"));
  root = join(realpathSync.native(mkdtempSync(join(tmpdir(), "loom-root-"))), "worktrees");
  stores = openStores(dataDir);
  projects = new Projects(stores.db);
  repo = await makeRepo("shop");
  repoDir = dirname(repo);
  projectId = (await projects.add(repo)).id;
  worktrees = new Worktrees({ db: stores.db, projects, root: () => root });
});
afterEach(() => {
  stores.close();
  for (const dir of [dataDir, repoDir, dirname(root)]) {
    rmSync(dir, { recursive: true, force: true });
  }
});

async function commitIn(cwd: string, file: string, text: string, message = `Add ${file}`) {
  await writeFile(join(cwd, file), text);
  await git(cwd, "add", file);
  await git(cwd, "commit", "-m", message);
}

test("a slug is the title in lower-case ASCII, at most 40 characters", () => {
  expect(slugFrom("Fix the Login Button!")).toBe("fix-the-login-button");
  expect(slugFrom("Café über naïve")).toBe("cafe-uber-naive");
  expect(slugFrom("🚀")).toBe("workspace");
  expect(slugFrom("a".repeat(39) + " bcd")).toBe("a".repeat(39));
});

test("a Worktree starts from the base branch, on its own branch, under the root", async () => {
  const worktree = await worktrees.create({ projectId, title: "Fix login" });
  expect(worktree).toMatchObject({
    projectId,
    path: join(root, projectId, "fix-login"),
    branch: "loom/fix-login",
    baseBranch: "main",
    state: "ready",
  });
  expect(worktree.baseCommit).toBe(await git(repo, "rev-parse", "main"));
  expect(await git(worktree.path, "rev-parse", "--abbrev-ref", "HEAD")).toBe("loom/fix-login");
});

test("a removed Worktree's path is never handed out again", async () => {
  const first = await worktrees.create({ projectId, title: "Fix login" });
  await worktrees.remove(first.id);
  expect(existsSync(first.path)).toBe(false);

  const second = await worktrees.create({ projectId, title: "Fix login" });
  expect(second.path).not.toBe(first.path);
  expect(second.path).toBe(join(root, projectId, "fix-login-2"));

  // Not even after the Project is forgotten and added again.
  await worktrees.remove(second.id);
  projects.remove(projectId);
  const again = await projects.add(repo);
  const third = await worktrees.create({ projectId: again.id, title: "Fix login" });
  expect([first.path, second.path]).not.toContain(third.path);
});

test("a name is skipped while its folder or branch exists outside Loom", async () => {
  mkdirSync(join(root, projectId, "busy"), { recursive: true });
  await git(repo, "branch", "loom/busy-2");
  const worktree = await worktrees.create({ projectId, title: "busy" });
  expect(worktree.path).toBe(join(root, projectId, "busy-3"));
});

test("an unmerged branch survives removal", async () => {
  const worktree = await worktrees.create({ projectId, title: "New feature" });
  await commitIn(worktree.path, "feature.txt", "work\n");
  const tip = await git(worktree.path, "rev-parse", "HEAD");

  const removed = await worktrees.remove(worktree.id);
  expect(removed).toMatchObject({ state: "removed", branchKept: true });
  expect(existsSync(worktree.path)).toBe(false);
  expect(await git(repo, "rev-parse", "loom/new-feature")).toBe(tip);
});

test("a merged branch is deleted with its Worktree", async () => {
  const worktree = await worktrees.create({ projectId, title: "Merged" });
  await commitIn(worktree.path, "merged.txt", "work\n");
  await git(repo, "merge", "--no-ff", "-m", "Merge", "loom/merged");

  const removed = await worktrees.remove(worktree.id);
  expect(removed.branchKept).toBe(false);
  await expect(git(repo, "rev-parse", "--verify", "loom/merged")).rejects.toThrow(/exited with/);
});

test("a squash-merged branch is deleted with its Worktree", async () => {
  const worktree = await worktrees.create({ projectId, title: "Squashed" });
  await commitIn(worktree.path, "a.txt", "a\n");
  await commitIn(worktree.path, "b.txt", "b\n");
  // Meanwhile the base branch moves on.
  await commitIn(repo, "other.txt", "other\n");
  await git(repo, "merge", "--squash", "loom/squashed");
  await git(repo, "commit", "-m", "Squashed work");

  const removed = await worktrees.remove(worktree.id);
  expect(removed.branchKept).toBe(false);
  await expect(git(repo, "rev-parse", "--verify", "loom/squashed")).rejects.toThrow(/exited with/);
});

test("a squash-merged branch with more work after the merge is kept", async () => {
  const worktree = await worktrees.create({ projectId, title: "More" });
  await commitIn(worktree.path, "a.txt", "a\n");
  await git(repo, "merge", "--squash", "loom/more");
  await git(repo, "commit", "-m", "Squashed");
  await commitIn(worktree.path, "b.txt", "b\n");

  expect((await worktrees.remove(worktree.id)).branchKept).toBe(true);
  expect(await git(repo, "rev-parse", "--verify", "loom/more")).toMatch(/^[0-9a-f]{40}$/);
});

test("removal refuses uncommitted changes unless the person discards them", async () => {
  const worktree = await worktrees.create({ projectId, title: "Dirty" });
  await writeFile(join(worktree.path, "draft.txt"), "unsaved\n");

  await expect(worktrees.remove(worktree.id)).rejects.toThrow(/uncommitted changes \(draft\.txt\)/);
  expect(worktrees.get(worktree.id)!.state).toBe("ready");
  expect(existsSync(join(worktree.path, "draft.txt"))).toBe(true);

  const removed = await worktrees.remove(worktree.id, { discard: true });
  expect(removed.state).toBe("removed");
  expect(existsSync(worktree.path)).toBe(false);
});

test("removal stops the Worktree's processes before deleting it", async () => {
  const worktree = await worktrees.create({ projectId, title: "Busy" });
  const order: string[] = [];
  await worktrees.remove(worktree.id, {
    stopProcesses: async () => {
      order.push(existsSync(worktree.path) ? "stopped, folder still there" : "too late");
    },
  });
  expect(order).toEqual(["stopped, folder still there"]);
});

test(".worktreeinclude copies the gitignored files it lists, and only those", async () => {
  await writeFile(join(repo, ".gitignore"), ".env\nsecrets/\n");
  await writeFile(
    join(repo, ".worktreeinclude"),
    "# local files\n.env\nsecrets\nREADME.md\nmissing.txt\n*.log\n../outside\n",
  );
  await writeFile(join(repo, "README.md"), "tracked\n");
  await git(repo, "add", ".gitignore", ".worktreeinclude", "README.md");
  await git(repo, "commit", "-m", "Setup files");
  await writeFile(join(repo, ".env"), "TOKEN=1\n");
  mkdirSync(join(repo, "secrets", "nested"), { recursive: true });
  await writeFile(join(repo, "secrets", "nested", "key.pem"), "key\n");

  const worktree = await worktrees.create({ projectId, title: "With env" });
  expect(readFileSync(join(worktree.path, ".env"), "utf8")).toBe("TOKEN=1\n");
  expect(readFileSync(join(worktree.path, "secrets", "nested", "key.pem"), "utf8")).toBe("key\n");
  expect(worktree.notes).toEqual([
    "Skipped missing.txt: it isn't in the main checkout",
    "Skipped *.log: .worktreeinclude takes literal paths, not patterns",
    "Skipped ../outside: .worktreeinclude takes paths inside the repository",
    "Copied .env",
    "Copied secrets (1 files)",
    "Skipped README.md: git doesn't ignore it, so the Worktree already has it",
  ]);
  // The copies are ignored, so they are no change and don't block removal.
  expect(await worktrees.uncommittedChanges(worktree.id)).toEqual([]);
});

test("setup runs in the Worktree and stores the tail of its output", async () => {
  projects.update({
    id: projectId,
    setupCommand:
      process.platform === "win32"
        ? 'echo setting up "%LOOM_BRANCH%" && echo done> marker.txt'
        : 'echo setting up "$LOOM_BRANCH" && echo done > marker.txt',
  });
  const worktree = await worktrees.create({ projectId, title: "Setup" });
  const seen: string[] = [];
  const run = await worktrees.runSetup(worktree.id, { onOutput: (text) => seen.push(text) });

  expect(run).toMatchObject({ kind: "setup", state: "passed", exitCode: 0 });
  expect(run!.output).toContain("setting up");
  expect(run!.output).toContain("loom/setup");
  expect(seen.join("")).toContain("setting up");
  expect(readFileSync(join(worktree.path, "marker.txt"), "utf8").trim()).toBe("done");
  expect(worktrees.lastRun(worktree.id, "setup")).toEqual(run);
  // The Windows script lives in git's folder for the Worktree, not in the tree.
  expect(await worktrees.uncommittedChanges(worktree.id)).toEqual(["marker.txt"]);
});

test("a failing setup is stored as failed with its exit code", async () => {
  projects.update({ id: projectId, setupCommand: "echo broken && exit 3" });
  const worktree = await worktrees.create({ projectId, title: "Broken" });
  const run = await worktrees.runSetup(worktree.id);
  expect(run).toMatchObject({ state: "failed", exitCode: 3 });
  expect(run!.output).toContain("broken");
});

test("without a setup command there is nothing to run", async () => {
  const worktree = await worktrees.create({ projectId, title: "Plain" });
  expect(await worktrees.runSetup(worktree.id)).toBeNull();
});

test("a root inside a Project is refused", async () => {
  const inside = new Worktrees({
    db: stores.db,
    projects,
    root: () => join(repo, ".worktrees"),
  });
  await expect(inside.create({ projectId, title: "x" })).rejects.toThrow(WorktreeError);
  await expect(inside.create({ projectId, title: "x" })).rejects.toThrow(/outside every Project/);
});

test("after a restart, a create cut off is rolled back and a removal is finished", async () => {
  const creating = await worktrees.create({ projectId, title: "Half made" });
  const removing = await worktrees.create({ projectId, title: "Half gone" });
  stores.db.write((tx) => {
    tx.run("UPDATE worktrees SET state = 'creating' WHERE id = ?", creating.id);
    tx.run("UPDATE worktrees SET state = 'removing' WHERE id = ?", removing.id);
  });

  await new Worktrees({ db: stores.db, projects, root: () => root }).recover();

  expect(worktrees.get(creating.id)).toMatchObject({ state: "removed" });
  expect(existsSync(creating.path)).toBe(false);
  await expect(git(repo, "rev-parse", "--verify", creating.branch)).rejects.toThrow(/exited with/);
  expect(worktrees.get(removing.id)).toMatchObject({ state: "removed", branchKept: false });
  expect(existsSync(removing.path)).toBe(false);
  expect(await git(repo, "worktree", "list", "--porcelain")).not.toContain("half");
});
