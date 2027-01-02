// A Page's cover, over the wire: the person's and Claude's changes to it, and everything
// that goes along with the Page (docs/adr/0017-a-page-style-is-values-not-css.md).

import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { attachmentUrl, type Page, type PageCover } from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { AgentChat } from "../testing/fake-agent.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { idOf, picture, send } from "../testing/send-attachment.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { writtenPage, type Block } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
let repository: string;
/** What to delete at the end. */
const folders: string[] = [];
const newFolder = () => {
  const folder = mkdtempSync(join(tmpdir(), "loom-covers-"));
  folders.push(folder);
  return folder;
};
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake", "--worktree-root", newFolder()], {
    clock: new Date(2026, 9, 1, 9),
  });
  loom = await connectClient(server);
  repository = await makeRepo("garden");
  folders.push(dirname(repository));
  projectId = (await loom.client.project.add({ path: repository, name: "Garden" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** A 1×1 picture. */
const dot = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);
const fog: PageCover = {
  of: { type: "gradient", colours: ["#e4eaef", "#aebdca"], angle: 135 },
  height: "medium",
  at: 50,
};
const photo = (id: string, name = "garden.png"): PageCover => ({
  of: { type: "picture", id, name },
  height: "high",
  at: 20,
});

async function worktreeOf(workspaceId: string): Promise<string> {
  for await (const event of await loom.client.workspace.subscribe({ workspaceId })) {
    if (event.type === "snapshot") return event.data.workspace.worktree!.path;
  }
  throw new Error("The stream ended");
}
const newPage = (title: string, more: object = {}) =>
  loom.client.page.create({ projectId, workspaceId: null, parentId: null, title, ...more });
const setCover = (pageId: string, to: PageCover | null) =>
  loom.client.page.setStyle({ pageId, change: { part: "cover", to } });
async function pageOf(id: string): Promise<Page | undefined> {
  for await (const event of await loom.client.page.list()) {
    if (event.type === "snapshot") return event.data.find((page) => page.id === id);
  }
  return undefined;
}
const coverOf = async (id: string) => (await pageOf(id))?.style?.cover;

test("a cover is a change in the Page's history, and going back brings the one before", async () => {
  const page = await newPage("Beds");
  expect(page).not.toHaveProperty("style");
  expect((await setCover(page.id, fog)).style).toEqual({ cover: fog });
  const [withFog] = await loom.client.page.versions({ pageId: page.id });
  await server.setClock(new Date(2026, 9, 1, 14));
  await setCover(page.id, null);
  expect(await pageOf(page.id)).not.toHaveProperty("style");
  await loom.client.page.restore({ pageId: page.id, versionId: withFog!.id });
  expect(await coverOf(page.id)).toEqual(fog);
});

test("a cover is only what Loom can draw", async () => {
  const { id } = await newPage("Refused");
  const gradient = (colours: string[]) =>
    setCover(id, { ...fog, of: { type: "gradient", colours, angle: 0 } });
  await expect(gradient(["red", "#000000"])).rejects.toThrow("Input validation failed");
  await expect(gradient(["#000000", "url(https://example.com)"])).rejects.toThrow(
    "Input validation failed",
  );
  await expect(setCover(id, photo("https://example.com/a.jpg"))).rejects.toThrow(
    "Input validation failed",
  );
  expect(await coverOf(id)).toBeUndefined();
});

test("what is made from a Template has its cover, and so has a Page filled from it", async () => {
  const template = await newPage("Plan", { template: true });
  await setCover(template.id, fog);
  const made = await newPage("Spring", { from: template.id });
  expect(made.style).toEqual({ cover: fog });
  const empty = await newPage("Summer");
  await loom.client.page.startFrom({ pageId: empty.id, template: template.id });
  expect(await coverOf(empty.id)).toEqual(fog);
  // One that has its own keeps it.
  const own = await newPage("Autumn");
  await setCover(own.id, { ...fog, height: "low" });
  await loom.client.page.startFrom({ pageId: own.id, template: template.id });
  expect(await coverOf(own.id)).toMatchObject({ height: "low" });
  const saved = await loom.client.page.saveAsTemplate({ pageId: made.id });
  expect(saved.style).toEqual({ cover: fog });
});

test("a card shows the cover before the first picture in the text", async () => {
  const inText = await send(server, loom, "in the text");
  const onTop = await send(server, loom, "on top");
  const page = await writtenPage(loom, { projectId }, "Card", [
    picture(inText, "text.png") as Block,
  ]);
  const shown = async () => (await loom.client.page.glances({ pageIds: [page.id] }))[0]!.picture;
  expect(await shown()).toEqual({ id: inText, name: "text.png" });
  await setCover(page.id, photo(onTop));
  expect(await shown()).toEqual({ id: onTop, name: "garden.png" });
  await setCover(page.id, fog);
  expect(await shown()).toEqual({ id: inText, name: "text.png" });
});

test("an export has the picture over the title", async () => {
  const page = await newPage("Going out");
  await setCover(page.id, photo(await send(server, loom, "exported")));
  const folder = newFolder();
  await loom.client.export.start({ as: "markdown", of: { kind: "page", id: page.id }, folder });
  const text = (name: string) => {
    const paths = readdirSync(folder, { recursive: true }) as string[];
    return readFileSync(
      join(
        folder,
        paths.find((path) => basename(path) === name)!,
      ),
      "utf8",
    );
  };
  await vi.waitFor(
    () => expect(text("Going out.md")).toBe("![garden.png](files/garden.png)\n\n# Going out\n"),
    5000,
  );
  expect(text("garden.png")).toBe("exported");
});

test("Claude gives a Page a cover, changes a part of it, and takes it away", async () => {
  const chat = await AgentChat.start(loom, projectId);
  const id = await send(server, loom, dot);
  const source = await writtenPage(loom, { projectId }, "Pictures", [
    picture(id, "dot.png") as Block,
  ]);
  await chat.calls("read", { page: source.id });
  const gradient = ["#e4eaef", "#aebdca"];
  const made = await chat.calls("create", { pages: [{ title: "New", cover: { gradient } }] });
  expect(made).toMatchObject({ isError: false, pages: [{ change: { cover: fog } }] });
  const pageId = made.pages![0]!.id;
  expect(await coverOf(pageId)).toEqual(fog);

  const cover = (change: object | null) =>
    chat.calls("edit", { edits: [{ page: pageId, cover: change }] });
  const address = attachmentUrl(id, "dot.png");
  const pictured = { of: { type: "picture", id, name: "dot.png" }, height: "medium", at: 80 };
  expect(await cover({ picture: address, at: 80 })).toMatchObject({
    isError: false,
    pages: [{ change: { cover: { from: fog, to: pictured } } }],
  });
  await cover({ height: "low" });
  expect(await coverOf(pageId)).toEqual({ ...pictured, height: "low" });
  const read = await chat.calls("read", { page: pageId });
  expect(read.text).toContain(`Its cover is the picture ${address}, height low, at 80.`);
  // It can look at it too.
  const seen = await chat.calls("read", { page: pageId, attachment: address });
  expect(seen).toMatchObject({ isError: false });

  expect(await cover(null)).toMatchObject({ isError: false });
  expect(await coverOf(pageId)).toBeUndefined();
});

test("a cover of Claude's comes from no website and from no Page it doesn't see", async () => {
  const chat = await AgentChat.start(loom, projectId);
  const other = await loom.client.project.add({ name: "Money" });
  const hidden = await send(server, loom, "hidden");
  const page = await loom.client.page.create({
    projectId: other.id,
    workspaceId: null,
    parentId: null,
  });
  await setCover(page.id, photo(hidden));
  const refusal = async (cover: object) => {
    const { isError, text } = await chat.calls("create", { pages: [{ title: "New", cover }] });
    expect(isError).toBe(true);
    return text;
  };
  expect(await refusal({ picture: "https://example.com/a.jpg" })).toContain("web address");
  expect(await refusal({ picture: attachmentUrl(hidden, "a.png") })).toContain("sees no picture");
  expect(await refusal({ height: "low" })).toContain("Say what the cover shows");
  expect(
    await refusal({ picture: attachmentUrl(hidden, "a.png"), gradient: ["#000000", "#ffffff"] }),
  ).toContain("one of a `picture`, a `photo` and a `gradient`");
});

test("Undo of a turn takes the cover back, but not one the person picked since", async () => {
  const chat = await AgentChat.start(loom, projectId);
  const [one, two] = [await newPage("One"), await newPage("Two")];
  await setCover(one.id, fog);
  const cover = { gradient: ["#000000", "#ffffff"] };
  const events = await chat.say(
    [
      ["read", { page: one.id }],
      ["read", { page: two.id }],
      ["edit", { edits: [one, two].map(({ id }) => ({ page: id, cover })) }],
    ]
      .map(([tool, input]) => `loom ${tool as string} ${JSON.stringify(input)}`)
      .join("\n"),
  );
  const { turn } = events.find((event) => event.type === "turn-started")!;
  const mine = { ...fog, height: "high" } as const;
  await setCover(two.id, mine);
  const { pages } = await loom.client.session.undoTurn({
    sessionId: chat.id,
    turn: turn!,
    again: false,
  });
  expect(pages.find(({ id }) => id === one.id)).toMatchObject({ undone: true, left: [] });
  expect(pages.find(({ id }) => id === two.id)).toMatchObject({ left: [{ what: "cover" }] });
  expect(await coverOf(one.id)).toEqual(fog);
  expect(await coverOf(two.id)).toEqual(mine);
});

test("a picture of a Workspace's Worktree becomes a cover, and Loom keeps its own copy", async () => {
  const { id } = await loom.client.workspace.create({ projectId, name: "Wall", text: "hello" });
  const chat = await AgentChat.inWorkspace(loom, id);
  const worktree = await worktreeOf(id);
  writeFileSync(join(worktree, "wall.png"), dot);
  writeFileSync(join(worktree, "notes.txt"), "beans");
  const made = await chat.calls("create", {
    pages: [{ title: "Wall", cover: { picture: "wall.png", height: "low" } }],
  });
  expect(made).toMatchObject({ isError: false });
  expect(await coverOf(made.pages![0]!.id)).toEqual({
    of: { type: "picture", id: idOf(dot), name: "wall.png" },
    height: "low",
    at: 50,
  });
  const notes = await chat.calls("create", {
    pages: [{ title: "Notes", cover: { picture: "notes.txt" } }],
  });
  expect(notes).toMatchObject({ isError: true });
  expect(notes.text).toContain("no picture");
});
