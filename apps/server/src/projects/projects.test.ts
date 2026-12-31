import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { runGit } from "../git/git-runner.ts";
import { openStores, type Stores } from "../db/stores.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { Projects } from "./projects.ts";

let dataDir: string;
let stores: Stores;
let projects: Projects;
const cleanup: string[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-projects-"));
  stores = openStores(dataDir);
  projects = new Projects(stores.db);
});
afterEach(() => {
  stores.close();
  for (const dir of [dataDir, ...cleanup.splice(0)]) rmSync(dir, { recursive: true, force: true });
});

async function repo(name?: string, branch?: string): Promise<string> {
  const path = await makeRepo(name, branch);
  cleanup.push(dirname(path));
  return path;
}

test("adding a repository records its top level, name and base branch", async () => {
  const path = await repo("Sample Repo", "trunk");
  mkdirSync(join(path, "src"));
  const added = await projects.add({ path: join(path, "src") }, 1000);
  expect(added).toEqual({
    id: "sample-repo",
    name: "Sample Repo",
    path,
    baseBranch: "trunk",
    addedAt: 1000,
    setupCommand: null,
    checkCommand: null,
    instructions: null,
  });
  expect(projects.list()).toEqual([added]);
});

test("the base branch is origin's default when the clone knows it", async () => {
  const upstream = await repo("upstream", "develop");
  const clones = mkdtempSync(join(tmpdir(), "loom-clone-"));
  cleanup.push(clones);
  await runGit(["clone", upstream, "clone"], { cwd: clones, kind: "network" });
  const clone = join(clones, "clone");
  await runGit(["switch", "-c", "feature"], { cwd: clone, kind: "write" });
  expect((await projects.add({ path: clone })).baseBranch).toBe("develop");
});

test("a folder outside any repository is refused with a reason", async () => {
  const plain = mkdtempSync(join(tmpdir(), "loom-plain-"));
  cleanup.push(plain);
  await expect(projects.add({ path: plain })).rejects.toMatchObject({
    reason: "invalid",
    message: expect.stringMatching(/isn't inside a git repository/),
  });
  await expect(projects.add({ path: join(plain, "missing") })).rejects.toMatchObject({
    message: expect.stringMatching(/There's no folder/),
  });
  await expect(projects.add({ path: "relative/path" })).rejects.toMatchObject({
    reason: "invalid",
  });
  expect(projects.list()).toEqual([]);
});

test("one repository can't be added twice, and same-named ones get distinct ids", async () => {
  const path = await repo("twin");
  await projects.add({ path: path });
  const differentCase = process.platform === "win32" ? path.toUpperCase() : path;
  await expect(projects.add({ path: differentCase })).rejects.toMatchObject({ reason: "conflict" });
  const other = await projects.add({ path: await repo("twin") });
  expect(other.id).toBe("twin-2");
});

const deletion = { by: { kind: "person" }, at: 1000 } as const;

test("a Project keeps its instructions through other changes, the Trash and a repository, until they are blank", async () => {
  const { id } = await projects.add({ name: "Garden" });
  const now = () => projects.get(id)?.instructions;
  expect(now()).toBeNull();
  projects.update({ id, instructions: "Write German." });
  projects.update({ id, name: "Allotment" });
  projects.remove(id, deletion)();
  projects.restore(id);
  await projects.addRepository(id, await repo());
  expect(now()).toBe("Write German.");
  projects.update({ id, instructions: null });
  expect(now()).toBeNull();
});

test("removing takes the Project away and leaves its files", async () => {
  const path = await repo();
  const added = await projects.add({ path: path });
  projects.remove(added.id, deletion)();
  expect(projects.list()).toEqual([]);
  expect(
    (await runGit(["rev-parse", "--show-toplevel"], { cwd: path, kind: "read" })).stdout,
  ).toBeTruthy();
  expect(() => projects.remove(added.id, deletion)).toThrow(/There's no Project/);
});

test("the live list sends a snapshot, then each add and remove", async () => {
  const events = projects.live.follow(undefined);
  expect((await events.next()).value).toMatchObject({ type: "snapshot", data: [] });
  const added = await projects.add({ path: await repo() });
  expect((await events.next()).value).toMatchObject({
    type: "delta",
    seq: 1,
    data: { type: "upsert", item: added },
  });
  projects.remove(added.id, deletion)();
  expect((await events.next()).value).toMatchObject({
    type: "delta",
    seq: 2,
    data: { type: "remove", id: added.id },
  });
  await events.return();
});

test("Projects survive closing and reopening the database", async () => {
  const added = await projects.add({ path: await repo() });
  stores.close();
  stores = openStores(dataDir);
  expect(new Projects(stores.db).list()).toEqual([added]);
});
