// A Project without a repository over the wire: made with a name alone, its
// refusals where a repository is needed, and getting one later.

import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { Project } from "@loom/contract";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let person: WsClient;
let folders: string;
let worktrees: string;

beforeAll(async () => {
  folders = realpathSync.native(mkdtempSync(join(tmpdir(), "loom-folders-")));
  worktrees = mkdtempSync(join(tmpdir(), "loom-worktrees-"));
  server = await spawnServer(["--agent", "fake", "--worktree-root", worktrees]);
  person = await connectClient(server);
});
afterAll(async () => {
  person?.close();
  await server?.stop();
  for (const dir of [folders, worktrees]) rmSync(dir, { recursive: true, force: true });
});

const repo = (name: string) => makeRepo(name, "main", folders);

async function projects(): Promise<Project[]> {
  const events = await person.client.project.list();
  const first = await events.next();
  await events.return?.();
  return (first.value as { data: Project[] }).data;
}

test("a Project is made with a name alone, and is kept", async () => {
  const garden = await person.client.project.add({ name: "  Garden " });
  expect(garden).toMatchObject({ id: "garden", name: "Garden", path: null, baseBranch: null });
  // Two may be called the same.
  const second = await person.client.project.add({ name: "Garden" });
  expect(second.id).toBe("garden-2");
  expect(await projects()).toEqual([garden, second]);
  await expect(person.client.project.add({ name: "  " })).rejects.toMatchObject({
    code: "BAD_REQUEST",
  });
  await expect(person.client.project.add({})).rejects.toMatchObject({ code: "BAD_REQUEST" });
});

test("a Project made with a folder has the name given, or the folder's", async () => {
  const path = await repo("shop");
  const named = await person.client.project.add({ name: "Corner shop", path });
  expect(named).toMatchObject({ name: "Corner shop", path, baseBranch: "main" });
  const plain = await person.client.project.add({ path: await repo("till") });
  expect(plain.name).toBe("till");
});

test("what needs a repository is refused in a Project without one", async () => {
  const { client } = person;
  const { id: projectId } = await client.project.add({ name: "House move" });
  const refusal = {
    code: "CONFLICT",
    message: "House move has no repository. Add one in its “…” first.",
  };
  await expect(client.workspace.create({ projectId, name: "Pack" })).rejects.toMatchObject(refusal);
  await expect(client.workspace.baseBranches({ projectId })).rejects.toMatchObject(refusal);
  await expect(
    client.workspace.createFrom({ projectId, query: "", among: "all" }),
  ).rejects.toMatchObject(refusal);
  await expect(client.files.tree({ checkout: { projectId } })).rejects.toMatchObject(refusal);
  await expect(client.session.create({ projectId, text: "hello" })).rejects.toMatchObject(refusal);
  await expect(client.project.update({ id: projectId, baseBranch: "main" })).rejects.toMatchObject(
    refusal,
  );
  // Its name is its own.
  expect((await client.project.update({ id: projectId, name: "Moving" })).name).toBe("Moving");
});

test("Doctor's checks pass over a Project without a repository", async () => {
  await person.client.project.add({ name: "Trip" });
  const { checks } = await person.client.doctor.run();
  expect(checks.find((check) => check.id === "worktree-root")).toMatchObject({ status: "pass" });
}, 60_000);

test("a repository added later brings files, a base branch and Workspaces", async () => {
  const { client } = person;
  const made = await client.project.add({ name: "Blog" });
  const path = await repo("blog-engine");
  mkdirSync(join(path, "posts"));
  writeFileSync(join(path, "posts", "one.md"), "# One\n");
  const added = await client.project.addRepository({ id: made.id, path: join(path, "posts") });
  // Its name and its address stay.
  expect(added).toEqual({ ...made, path, baseBranch: "main" });
  expect(await projects()).toContainEqual(added);
  expect((await client.files.tree({ checkout: { projectId: made.id } })).paths).toEqual([
    "posts/one.md",
  ]);
  const workspace = await client.workspace.create({ projectId: made.id, name: "Second post" });
  expect(workspace).toMatchObject({ projectId: made.id, title: "Second post" });

  await expect(
    client.project.addRepository({ id: made.id, path: await repo("other") }),
  ).rejects.toMatchObject({ code: "CONFLICT", message: "Blog already has a repository" });
  await expect(client.project.addRepository({ id: "nobody", path })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
});

test("a folder Loom can't take is refused in plain words, for a new Project and for one there is", async () => {
  const { client } = person;
  const { id } = await client.project.add({ name: "Choosy" });
  const taken = await repo("taken");
  await client.project.add({ name: "First", path: taken });
  const plain = join(folders, "plain");
  mkdirSync(plain);
  const missing = join(folders, "missing");
  const loop = join(folders, "loop");
  symlinkSync(loop, loop);
  const broken = join(folders, "broken");
  mkdirSync(broken);
  writeFileSync(join(broken, ".git"), "nonsense\n");
  const refusals: [string, string][] = [
    ["not/full", "Give the full path to the folder, not not/full"],
    [missing, `There's no folder at ${missing}`],
    [plain, `${plain} isn't inside a git repository`],
    [taken, `${taken} is already in Loom, as the Project First`],
    [loop, `Loom can't read ${loop}`],
    [broken, `Loom can't read the repository at ${broken}`],
  ];
  for (const [path, message] of refusals) {
    const refused = { message: expect.stringContaining(message) as string };
    await expect(client.project.add({ name: "New", path })).rejects.toMatchObject(refused);
    await expect(client.project.addRepository({ id, path })).rejects.toMatchObject(refused);
  }
  const after = await projects();
  expect(after.some((project) => project.name === "New")).toBe(false);
  expect(after.find((project) => project.id === id)?.path).toBeNull();
});

test("a removed Project can be put back at its address", async () => {
  const { client } = person;
  const made = await client.project.add({ name: "Recipes" });
  await client.project.update({ id: made.id, name: "Cooking" });
  await client.project.remove({ id: made.id });
  expect(await client.project.add({ id: made.id, name: "Cooking" })).toMatchObject({
    id: "recipes",
    name: "Cooking",
  });
});

test("a new Project without a repository doesn't take up a removed one's chats", async () => {
  const { client } = person;
  const old = await client.project.add({ path: await repo("notes") });
  await client.session.create({ projectId: old.id, text: "hello" });
  await client.project.remove({ id: old.id });
  expect((await client.project.add({ name: "Notes" })).id).toBe("notes-2");
});

test("a Project without a repository is there after a restart", async () => {
  const dataDir = mkdtempSync(join(folders, "data-"));
  const first = await spawnServer([], { dataDir });
  const before = await connectClient(first);
  const made = await before.client.project.add({ name: "Kept" });
  before.close();
  await first.stop();
  const second = await spawnServer([], { dataDir });
  const after = await connectClient(second);
  const events = await after.client.project.list();
  expect((await events.next()).value).toMatchObject({ type: "snapshot", data: [made] });
  await events.return?.();
  after.close();
  await second.stop();
});
