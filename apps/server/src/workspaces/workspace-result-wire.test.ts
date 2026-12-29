// What a landed Workspace leaves on the Page it was started from, over the wire: its
// Result, which Claude writes from the commit once it has landed, and the person can
// write themselves (docs/adr/0002-new-workspace-from-a-source.md).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { maxWorkspaceResult, type Page, type Workspace } from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { runGit } from "../git/git-runner.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { lineOf, linkOf, writtenPage } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 30_000 });

let server: SpawnedServer;
let loom: WsClient;
let shop: string;
let garden: string;
const folders: string[] = [];
const dataDir = mkdtempSync(join(tmpdir(), "loom-results-"));
const args = () => ["--agent", "fake", "--worktree-root", folders[0]!];
beforeAll(async () => {
  folders.push(mkdtempSync(join(tmpdir(), "loom-results-worktrees-")), dataDir);
  server = await spawnServer(args(), { dataDir });
  loom = await connectClient(server);
  const path = await makeRepo("shop");
  folders.push(dirname(path));
  // The squash commit takes the repository's identity.
  for (const [key, value] of [
    ["user.name", "Person"],
    ["user.email", "person@example.invalid"],
  ]) {
    await runGit(["config", key!, value!], { cwd: path, kind: "write" });
  }
  shop = (await loom.client.project.add({ path, name: "Shop" })).id;
  garden = (await loom.client.project.add({ name: "Garden" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

async function restart(how: "stop" | "kill"): Promise<void> {
  loom.close();
  if (how === "kill") {
    const exited = new Promise((resolve) => server.child.once("exit", resolve));
    server.child.kill("SIGKILL");
    await exited;
  }
  await server.stop();
  server = await spawnServer(args(), { dataDir });
  loom = await connectClient(server);
}

async function workspaceNow({ id }: Pick<Workspace, "id">): Promise<Workspace> {
  for await (const event of await loom.client.workspace.list()) {
    if (event.type === "snapshot") return event.data.find((each) => each.id === id)!;
  }
  throw new Error("The list of Workspaces ended");
}

/** Lands a Workspace whose agent wrote these words into `file`, started from the Page if there is one. */
async function landed(file: string, page?: Page, words = "hello"): Promise<Workspace> {
  const { id: workspaceId } = await loom.client.workspace.create({
    projectId: shop,
    text: `write ${file} ${words}`,
    permissionMode: "full-access",
    ...(page ? { source: { kind: "page" as const, pageId: page.id } } : {}),
  });
  await AgentChat.inWorkspace(loom, workspaceId);
  return loom.client.workspace.land({
    workspaceId,
    route: "local",
    title: `Add ${file}`,
    checkOverride: "The Project has no check.",
  });
}
const pageIn = (projectId: string, title: string) =>
  writtenPage(loom, { projectId }, title, ["As agreed"]);
const linesFor = async (chat: AgentChat, { id }: Page) => {
  const { text } = await chat.calls("read", { page: id });
  return /Workspaces started from it:\n((?:- .*\n)+)/.exec(text)?.[1];
};

test("Claude writes the Result from the commit, also for a Page of another Project, and leaves the Page as it is", async () => {
  const page = await pageIn(garden, "Water the beds");
  const before = await loom.client.page.versions({ pageId: page.id });
  const { id, landing, updatedAt } = await landed("beds.txt", page);
  expect(landing).toMatchObject({ title: "Add beds.txt" });
  await vi.waitFor(async () =>
    expect((await workspaceNow({ id })).result).toEqual({
      state: "written",
      text: "It changed beds.txt.",
    }),
  );
  // Nothing happened in the Workspace since it closed, and nothing on the Page.
  expect((await workspaceNow({ id })).updatedAt).toBe(updatedAt);
  expect(await loom.client.page.versions({ pageId: page.id })).toEqual(before);
});

test("landing doesn't wait for the Result, and what the person writes meanwhile stays", async () => {
  const { id, state, result } = await landed("hang.txt", await pageIn(shop, "Hang it up"));
  expect(state).toBe("closed");
  expect(result).toEqual({ state: "writing" });
  const text = "It hangs in the hall.";
  const set = await loom.client.workspace.setResult({ workspaceId: id, text: ` ${text} ` });
  expect(set.result).toEqual({ state: "written", text });
  await restart("stop");
  expect((await workspaceNow({ id })).result).toEqual({ state: "written", text });

  await loom.client.workspace.setResult({ workspaceId: id, text: "" });
  expect(await workspaceNow({ id })).not.toHaveProperty("result");
});

test("one that can't be written, or that a stop of Loom cut off, leaves the commit's title", async () => {
  const failed = await landed("fail.txt", await pageIn(shop, "Fail"));
  await vi.waitFor(async () => expect(await workspaceNow(failed)).not.toHaveProperty("result"));
  for (const how of ["stop", "kill"] as const) {
    const hanging = await landed("hang.txt", await pageIn(shop, `Hang, ${how}`), how);
    expect(hanging.result).toEqual({ state: "writing" });
    await restart(how);
    expect(await workspaceNow(hanging)).not.toHaveProperty("result");
    expect(await workspaceNow(hanging)).toMatchObject({ landing: { title: "Add hang.txt" } });
  }
});

test("only a landed Workspace has one, and Claude writes none where no Page shows it", async () => {
  expect(await landed("alone.txt")).not.toHaveProperty("result");
  const page = await pageIn(shop, "Never lands");
  const { id: workspaceId } = await loom.client.workspace.create({
    projectId: shop,
    source: { kind: "page", pageId: page.id },
  });
  const set = (text: string) => loom.client.workspace.setResult({ workspaceId, text });
  await expect(set("Done!")).rejects.toMatchObject({ code: "CONFLICT" });
  await expect(set("a".repeat(maxWorkspaceResult + 1))).rejects.toMatchObject({
    code: "BAD_REQUEST",
  });
});

test("an agent reads the Result on the Workspace's line, and of another Project's only the name", async () => {
  const page = await pageIn(garden, "Paint the shop");
  const { id: workspaceId } = await landed("paint.txt", page);
  const text = "It is blue now.\n- And [red](/pages/x) inside.";
  await loom.client.workspace.setResult({ workspaceId, text });
  const across = await AgentChat.start(loom, null);
  expect(await linesFor(across, page)).toMatch(
    /^- Paint the shop: landed on \d{4}-\d\d-\d\d\. It is blue now\. - And \[red\]\(\/pages\/x\) inside\.\n$/,
  );
  await loom.client.workspace.setResult({ workspaceId, text: "" });
  expect(await linesFor(across, page)).toMatch(/landed on \S+ as “Add paint\.txt”\n$/);
  expect(await linesFor(await AgentChat.start(loom, garden), page)).toBe(
    "- Paint the shop, in another Project\n",
  );
  // So it does of one that a Page links to.
  await loom.client.workspace.setResult({ workspaceId, text: "It is blue now." });
  const notes = await writtenPage(loom, { projectId: shop }, "Notes", [
    lineOf(linkOf({ kind: "workspace", id: workspaceId })),
  ]);
  expect((await across.calls("read", { page: notes.id })).text).toMatch(
    /\n- \[Paint the shop\]\(\/workspaces\/\S+\): landed on \S+\. It is blue now\.\n/,
  );
});
