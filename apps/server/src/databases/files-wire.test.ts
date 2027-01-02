// Files as a Property, over the wire: they stay for as long as a row, a Button or a change
// holds them, Search finds the row by them, and an export takes them along. And Claude reads
// them, and gives a row some (docs/adr/0021).

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { attachmentUrl, heldFile, type Page } from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { did, refused } from "../testing/claude-calls.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { pdfOf } from "../testing/pdf.ts";
import { idOf, send } from "../testing/send-attachment.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/** A PDF is read, and files are cleared away, beside everything else. */
const unhurried = { timeout: 15_000 };
const day = (month: number, date: number) => new Date(2026, month - 1, date, 12);
let server: SpawnedServer;
let loom: WsClient;
let chat: AgentChat;
let repo: string;
let worktree: string;
let bills: Page;
let receipts: string;
const worktrees = mkdtempSync(join(tmpdir(), "loom-files-worktrees-"));
const outside = mkdtempSync(join(tmpdir(), "loom-files-out-"));
const dot = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);
beforeAll(async () => {
  repo = await makeRepo("bills");
  server = await spawnServer(["--agent", "fake", "--worktree-root", worktrees], {
    clock: day(3, 1),
  });
  loom = await connectClient(server);
  const { client } = loom;
  const { id: projectId } = await client.project.add({ path: repo, name: "House" });
  bills = await client.page.create({
    projectId,
    workspaceId: null,
    parentId: null,
    title: "Bills",
    database: true,
  });
  const added = await client.database.addProperty({
    databaseId: bills.id,
    name: "Receipts",
    type: "files",
  });
  receipts = added.property.id;
  const made = await client.workspace.create({ projectId, name: "Shed", text: "hello" });
  chat = await AgentChat.inWorkspace(loom, made.id);
  worktree = await worktreeOf(made.id);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  for (const folder of [outside, repo, worktrees]) rmSync(folder, { recursive: true, force: true });
});

async function worktreeOf(workspaceId: string): Promise<string> {
  for await (const event of await loom.client.workspace.subscribe({ workspaceId })) {
    if (event.type === "snapshot") return event.data.workspace.worktree!.path;
  }
  throw new Error("The stream ended");
}

test("a gallery's card shows the first picture a row holds, where it has none in its text", async () => {
  const row = await newRow("The new hinge");
  const seen = async () =>
    (await loom.client.page.glances({ pageIds: [row.id] })).map(({ picture }) => picture);
  expect(await seen()).toEqual([null]);
  const bill = await send(server, loom, pdfOf(["Hinge"]));
  const photo = await send(server, loom, dot);
  await give(row, [
    heldFile({ id: bill, name: "bill.pdf" }),
    heldFile({ id: photo, name: "hinge.png" }),
  ]);
  expect(await seen()).toEqual([{ id: photo, name: "hinge.png" }]);
  await give(row, null);
});

const newRow = (title: string) =>
  loom.client.page.create({
    projectId: bills.projectId,
    workspaceId: null,
    parentId: bills.id,
    title,
  });
const give = (row: Page, value: string[] | null) =>
  loom.client.database.setValues({ rows: [{ page: row.id, values: { [receipts]: value } }] });
async function heldBy(row: Page): Promise<unknown> {
  for await (const event of await loom.client.database.subscribe({ databaseId: bills.id })) {
    if (event.type !== "snapshot") continue;
    return event.data.rows.find(({ page }) => page === row.id)?.values[receipts];
  }
  throw new Error("The stream ended");
}

test("Search finds the row by a file's name and by what a PDF in it says, for as long as it holds it", async () => {
  const row = await newRow("Paint for the shed");
  const id = await send(server, loom, pdfOf(["Ultramarine, two tins"]));
  await give(row, [heldFile({ id, name: "hardware store.pdf" })]);
  const found = async (words: string) =>
    (await loom.client.search.find({ text: words, projectId: null, recent: [] })).results.map(
      (result) => result.id,
    );
  await expect.poll(() => found("hardware"), unhurried).toEqual([row.id]);
  await expect.poll(() => found("ultramarine"), unhurried).toEqual([row.id]);
  await give(row, null);
  await expect.poll(() => found("ultramarine"), unhurried).toEqual([]);
});

test("Claude reads them, sees a picture and gives a row a file of its Worktree beside those it has", async () => {
  const row = await newRow("Wood");
  const id = await send(server, loom, dot);
  await give(row, [heldFile({ id, name: "till (1).png" })]);
  const address = attachmentUrl(id, "till (1).png");

  const read = await did(chat, "read", { page: row.id });
  expect(read.text).toContain(`- Receipts (Files): [till (1).png](${address})`);
  const looked = await did(chat, "read", { page: row.id, attachment: address });
  expect(looked.text).toContain("A picture of 1×1 pixels");

  writeFileSync(join(worktree, "note.txt"), "Paid in cash");
  const edits = [{ page: row.id, values: { Receipts: [address, "note.txt"] } }];
  await did(chat, "edit", { edits });
  const note = heldFile({ id: idOf("Paid in cash"), name: "note.txt" });
  expect(await heldBy(row)).toEqual([heldFile({ id, name: "till (1).png" }), note]);

  // A new row, and one that is no file of its.
  await did(chat, "create", {
    pages: [{ in: bills.id, title: "Nails", values: { Receipts: ["note.txt"] } }],
  });
  const unknown = attachmentUrl("d".repeat(64), "secret.pdf");
  expect(
    await refused(chat, "edit", { edits: [{ page: row.id, values: { Receipts: [unknown] } }] }),
  ).toContain("sees no picture or file");
  expect(await heldBy(row)).toHaveLength(2);
});

test("an export takes them along, and the row's file leads to them", async () => {
  const row = await newRow("Lamp");
  const id = await send(server, loom, "a lamp's bill");
  await give(row, [heldFile({ id, name: "lamp.txt" })]);
  const started = await loom.client.export.start({
    as: "markdown",
    of: { kind: "page", id: row.id },
    folder: outside,
  });
  if (!started.began) throw new Error("It is there already");
  let folder: string | null = null;
  for await (const { data } of await loom.client.export.status()) {
    if (data?.id !== started.status.id || data.state === "running") continue;
    expect(data).toMatchObject({ state: "done", why: null });
    folder = data.folder;
    break;
  }
  expect(readFileSync(join(folder!, "Lamp.md"), "utf8")).toMatch(
    /Receipts:?\**:? \[lamp\.txt\]\((.*\/)?lamp\.txt\)/,
  );
});

test("one stays while a row, its history or a Button holds it, and goes when none does", async () => {
  const { client } = loom;
  const isKept = (id: string) => existsSync(join(server.dataDir, "attachments", id));
  const [held, trashed, taken, pressed] = await Promise.all(
    ["held", "trashed", "taken out", "pressed"].map((content) => send(server, loom, content)),
  );
  const rows = await Promise.all(["One", "Two", "Three"].map(newRow));
  for (const [index, id] of [held!, trashed!, taken!].entries()) {
    await give(rows[index]!, [heldFile({ id, name: "bill.txt" })]);
  }
  await client.page.remove({ pageId: rows[1]!.id });
  await give(rows[2]!, null);
  await client.database.addProperty({
    databaseId: bills.id,
    name: "Attach the form",
    type: "button",
    sets: [{ property: receipts, to: [heldFile({ id: pressed!, name: "form.txt" })] }],
  });
  await server.setClock(day(3, 25));
  expect([held, trashed, taken, pressed].map((id) => isKept(id!))).toEqual([
    true,
    true,
    true,
    true,
  ]);
  await server.setClock(day(5, 20));
  await expect.poll(() => isKept(taken!), unhurried).toBe(false);
  expect([held, trashed, pressed].map((id) => isKept(id!))).toEqual([true, true, true]);
});
