// Attachments over the wire: how one comes in and is served, and how long Loom
// keeps it. What lies in the server's folder is looked at as the person would find it.

import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { attachmentUrl, maxAttachmentBytes } from "@loom/contract";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AgentChat } from "../testing/fake-agent.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { change, file, idOf, picture, send, sendPart } from "../testing/send-attachment.ts";
import { rawRequest, spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let dataDir: string;
let undo: (() => Promise<void> | void)[];
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-attachments-"));
  undo = [];
});
afterEach(async () => {
  for (const step of undo.toReversed()) await step();
  rmSync(dataDir, { recursive: true, force: true });
});

const day = (month: number, date: number, hour = 9) => new Date(2026, month - 1, date, hour);

async function start(clock = day(10, 1)): Promise<[SpawnedServer, WsClient]> {
  const server = await spawnServer(["--agent", "fake"], { dataDir, clock });
  undo.push(() => server.stop());
  const connected = await connectClient(server);
  undo.push(connected.close);
  return [server, connected];
}

async function newPage({ client }: WsClient): Promise<string> {
  const { id: projectId } = await client.project.add({ name: "Garden" });
  return (await client.page.create({ projectId, workspaceId: null, parentId: null })).id;
}

/** The names in the folder, unfinished ones included. */
const kept = () => {
  const folder = join(dataDir, "attachments");
  return existsSync(folder) ? readdirSync(folder).toSorted() : [];
};

const fetched = (server: SpawnedServer, id: string, name: string, headers = {}) =>
  fetch(`${server.origin}${attachmentUrl(id, name)}`, {
    headers: { cookie: server.cookie, ...headers },
  });

const stateOf = async ({ client }: WsClient, id: string) =>
  (await client.attachment.states({ ids: [id] }))[0]!.state;

test("one comes in a part at a time, goes on where it was cut off, and is kept once", async () => {
  const [server, window] = await start();
  const bytes = Buffer.alloc(2_500_000, "beans ");
  const id = idOf(bytes);
  const { client } = window;
  expect(await stateOf(window, id)).toBe("unsent");
  expect(await client.attachment.begin({ id, size: bytes.length })).toEqual({
    have: 0,
    here: false,
  });
  const size = bytes.length;
  const first = await sendPart(server, id, { size, at: 0, bytes: bytes.subarray(0, 1_000_000) });
  expect(await first.json()).toEqual({ have: 1_000_000, here: false });
  // Nothing is there under its name until it is whole.
  expect(kept()).not.toContain(id);
  expect((await fetched(server, id, "beans.png")).status).toBe(404);

  // The same part once more, as its answer never arrived: Loom says from where to go on.
  const again = await sendPart(server, id, { size, at: 0, bytes: bytes.subarray(0, 1_000_000) });
  expect(again.status).toBe(409);
  expect(await again.json()).toEqual({ have: 1_000_000, here: false });
  expect(await client.attachment.begin({ id, size })).toEqual({ have: 1_000_000, here: false });
  const rest = await sendPart(server, id, {
    size,
    at: 1_000_000,
    bytes: bytes.subarray(1_000_000),
  });
  expect(await rest.json()).toEqual({ have: size, here: true });

  expect(kept()).toEqual([id]);
  expect(await stateOf(window, id)).toBe("here");
  const served = await fetched(server, id, "beans.png");
  expect(served.status).toBe(200);
  expect(Buffer.from(await served.arrayBuffer())).toEqual(bytes);
  // Added once more, on another Page say, nothing has to be sent.
  expect(await client.attachment.begin({ id, size })).toEqual({ have: size, here: true });
  expect(kept()).toEqual([id]);
});

test("a video is served in the parts a player asks for, and to nobody as a page of its own", async () => {
  const [server, window] = await start();
  const id = await send(server, window, "0123456789");
  const part = async (range: string, more = {}) => {
    const answer = await fetched(server, id, "gate.mp4", { range, ...more });
    return [answer.status, answer.headers.get("content-range"), await answer.text()];
  };
  const whole = await fetched(server, id, "gate.mp4");
  expect(whole.headers.get("accept-ranges")).toBe("bytes");
  expect(whole.headers.get("content-type")).toBe("video/mp4");
  expect(whole.headers.get("content-disposition")).toMatch(/^attachment/);

  expect(await part("bytes=0-3")).toEqual([206, "bytes 0-3/10", "0123"]);
  expect(await part("bytes=7-")).toEqual([206, "bytes 7-9/10", "789"]);
  expect(await part("bytes=-2")).toEqual([206, "bytes 8-9/10", "89"]);
  expect(await part("bytes=8-99")).toEqual([206, "bytes 8-9/10", "89"]);
  expect(await part("bytes=10-")).toEqual([416, "bytes */10", ""]);
  const all = [200, null, "0123456789"];
  for (const other of ["bytes=0-1,4-5", "bytes=5-2", "lines=1-2", "bytes=-"]) {
    expect(await part(other)).toEqual(all);
  }
  expect(await part("bytes=0-3", { "if-range": `"${id}"` })).toEqual([206, "bytes 0-3/10", "0123"]);
  expect(await part("bytes=0-3", { "if-range": '"another"' })).toEqual(all);
});

test("an empty file is one too", async () => {
  const [server, window] = await start();
  const id = await send(server, window, "");
  const served = await fetched(server, id, "empty.txt");
  expect(served.status).toBe(200);
  expect(await served.text()).toBe("");
});

test("what is too large, isn't what it says, or is more than it says is refused, and nothing stays", async () => {
  const [server, { client }] = await start();
  const id = idOf("the beans");
  await expect(client.attachment.begin({ id, size: maxAttachmentBytes + 1 })).rejects.toThrow(
    "The limit is 100 MB",
  );
  const large = await sendPart(server, id, {
    size: maxAttachmentBytes + 1,
    at: 0,
    bytes: Buffer.from("the beans"),
  });
  expect(large.status).toBe(400);
  expect(await large.text()).toContain("The limit is 100 MB");

  const part = (size: number, words: string) =>
    sendPart(server, id, { size, at: 0, bytes: Buffer.from(words) });
  expect((await part(9, "the peas!")).status).toBe(400);
  expect((await part(5, "the beans")).status).toBe(400);
  expect(kept()).toEqual([]);
  expect((await part(9, "the beans")).status).toBe(200);
  expect(kept()).toEqual([id]);
});

test("what can't be written, as on a full disk, is answered, and not a lost connection", async () => {
  const [server, { client }] = await start();
  const bytes = Buffer.alloc(4 * 1024 * 1024, "beans ");
  const size = bytes.length;
  const id = idOf(bytes);
  // Nothing can be written over a folder either.
  mkdirSync(join(dataDir, "attachments", `.${id}.arriving`), { recursive: true });
  const { have: at } = await client.attachment.begin({ id, size });
  for (let count = 0; count < 5; count += 1) {
    const answer = await sendPart(server, id, { size, at, bytes });
    expect(answer.status).toBe(500);
  }
});

test("a whole file whose last step failed isn't sent again: only that step is", async () => {
  const [server, { client }] = await start();
  const bytes = Buffer.from("the beans");
  const [id, size] = [idOf(bytes), bytes.length];
  // It can't get its name while a folder has it.
  const inItsWay = join(dataDir, "attachments", id);
  mkdirSync(inItsWay, { recursive: true });
  expect((await sendPart(server, id, { size, at: 0, bytes })).status).toBe(500);
  expect(await client.attachment.begin({ id, size })).toEqual({ have: size, here: false });
  const nothingMore = { size, at: size, bytes: Buffer.alloc(0) };
  expect((await sendPart(server, id, nothingMore)).status).toBe(500);

  rmSync(inItsWay, { recursive: true });
  const last = await sendPart(server, id, nothingMore);
  expect(await last.json()).toEqual({ have: size, here: true });
  expect(kept()).toEqual([id]);
});

test("one that a crash left at its full length, but damaged, starts anew", async () => {
  const [server, { client }] = await start();
  const bytes = Buffer.from("the beans");
  const [id, size] = [idOf(bytes), bytes.length];
  mkdirSync(join(dataDir, "attachments"), { recursive: true });
  writeFileSync(join(dataDir, "attachments", `.${id}.arriving`), "the bea\0\0");
  expect(await client.attachment.begin({ id, size })).toEqual({ have: size, here: false });
  const last = await sendPart(server, id, { size, at: size, bytes: Buffer.alloc(0) });
  expect(await last.json()).toEqual({ have: 0, here: false });
  expect((await sendPart(server, id, { size, at: 0, bytes })).status).toBe(200);
  expect(kept()).toEqual([id]);
});

test("a part that stops coming is told apart from what Loom can't take, and goes on later", async () => {
  const [server, { client }] = await start();
  const bytes = Buffer.from("the beans");
  const id = idOf(bytes);
  const cut = await rawRequest(server.port, {
    method: "POST",
    path: `/attachments/${id}?size=9&at=0`,
    headers: { cookie: server.cookie, origin: server.origin, "content-length": "9" },
    body: "the b",
  });
  expect(cut.status).toBe(408);
  expect(await client.attachment.begin({ id, size: 9 })).toEqual({ have: 5, here: false });
});

test("after a crash in the middle there is no half file under a finished name, and it goes on", async () => {
  const [server, window] = await start();
  const bytes = Buffer.alloc(1_500_000, "peas ");
  const id = idOf(bytes);
  await sendPart(server, id, { size: bytes.length, at: 0, bytes: bytes.subarray(0, 900_000) });
  server.child.kill("SIGKILL");
  window.close();
  await new Promise((resolve) => server.child.once("exit", resolve));
  expect(kept()).not.toContain(id);

  const [restarted, back] = await start(day(10, 1, 10));
  expect(await stateOf(back, id)).toBe("unsent");
  const { have } = await back.client.attachment.begin({ id, size: bytes.length });
  expect(have).toBe(900_000);
  await send(restarted, back, bytes);
  expect(kept()).toEqual([id]);
});

test("only who is signed in gets or sends one, and no other website can", async () => {
  const [server, window] = await start();
  const id = await send(server, window, "the beans");
  const path = attachmentUrl(id, "beans.png");
  expect((await rawRequest(server.port, { path })).status).toBe(401);
  const elsewhere = { host: `evil.example:${server.port}`, cookie: server.cookie };
  expect((await rawRequest(server.port, { path, headers: elsewhere })).status).toBe(421);

  const other = idOf("others");
  const part = { size: 6, at: 0, bytes: Buffer.from("others") };
  expect((await sendPart(server, other, part, { cookie: "" })).status).toBe(401);
  expect((await sendPart(server, other, part, { origin: "https://evil.example" })).status).toBe(
    403,
  );
  expect(kept()).toEqual([id]);
});

test("a name says what one is served as, and is never a path", async () => {
  const [server, window] = await start();
  const page = "<script>fetch('/rpc/project/list')</script>";
  const id = await send(server, window, page);
  const how = async (name: string) => {
    const { status, headers } = await fetched(server, id, name);
    expect(status).toBe(200);
    // Whatever it is, it runs nothing, has no origin, and is what it is called.
    const policy = headers.get("content-security-policy")!;
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("sandbox");
    expect(policy).not.toContain("allow-");
    expect(headers.get("x-content-type-options")).toBe("nosniff");
    const [shows] = headers.get("content-disposition")!.split(";");
    return `${headers.get("content-type")}, ${shows}`;
  };
  expect(await how("beans.PNG")).toBe("image/png, inline");
  expect(await how("beans.jpg")).toBe("image/jpeg, inline");
  expect(await how("contract.pdf")).toBe("application/pdf, inline");
  const saved = "application/octet-stream, attachment";
  for (const name of [
    "a.html",
    "a.HTM",
    "a.xhtml",
    "a.xml",
    "a.js",
    "a.mjs",
    "a.css",
    "a.txt",
    "a.pdf.html",
    "html",
    "a.",
    ".png/",
  ]) {
    expect([name, await how(name)]).toEqual([name, saved]);
  }
  // Inside a Page an SVG is a picture. Opened on its own it is saved.
  expect(await how("drawing.svg")).toBe("image/svg+xml, attachment");

  const { headers } = await fetch(`${server.origin}${attachmentUrl(id, "a.pdf", { save: true })}`, {
    headers: { cookie: server.cookie },
  });
  expect(headers.get("content-disposition")).toMatch(/^attachment/);
  const odd = await fetched(server, id, `Übergabe "1"\r\nSet-Cookie: a=b;'.pdf`);
  expect(odd.headers.get("set-cookie")).toBeNull();
  expect(odd.headers.get("content-disposition")).toBe(
    "inline; filename*=UTF-8''%C3%9Cbergabe%20%221%22%0D%0ASet-Cookie%3A%20a%3Db%3B%27.pdf",
  );

  for (const path of ["..%2Floom.db", "%2e%2e%2fserver.json", `${id}%2F..%2F..%2Floom.db`]) {
    const headers2 = { cookie: server.cookie };
    const asked = await rawRequest(server.port, {
      path: `/attachments/${path}/a.png`,
      headers: headers2,
    });
    expect([path, asked.status]).toEqual([path, 404]);
    const sent = await rawRequest(server.port, {
      method: "POST",
      path: `/attachments/${path}?size=1&at=0`,
      headers: { ...headers2, origin: server.origin },
      body: "x",
    });
    expect([path, sent.status]).toEqual([path, 400]);
  }
});

test("a Page takes a picture and a file, and refuses what is no Attachment", async () => {
  const [server, window] = await start();
  const pageId = await newPage(window);
  const id = await send(server, window, "the beans");
  await change(window, pageId, [picture(id, "beans.png", "In July"), file(id, "beans.zip")]);
  for (const wrong of [
    picture("../loom.db", "beans.png"),
    picture("https://evil.example/a.png", "a.png"),
    { type: "file", attrs: { id, name: "", size: 3 } },
    { type: "picture", attrs: { ...picture(id, "a.png").attrs, shown: "huge" } },
    { type: "picture", attrs: { id, name: "a.png", size: 3 } },
  ]) {
    await expect(change(window, pageId, [wrong])).rejects.toThrow("This change ");
  }
});

// ---------------------------------------------------------------- how long one is kept

test("one stays for as long as a Page, a Version, the Trash or a change of the last 30 days holds it", async () => {
  const [server, window] = await start(day(10, 1));
  const { client } = window;
  const add = async (name: string) => {
    const id = await send(server, window, name);
    const pageId = await newPage(window);
    await change(window, pageId, [picture(id, `${name}.png`)]);
    return { id, pageId };
  };
  const inPage = await add("in a Page");
  const overnight = await add("in a Page overnight");
  const inTrash = await add("in the Trash");
  const sameDay = await add("removed on the same day");
  await change(window, sameDay.pageId, [], 1);
  const deleted = await add("deleted for good");
  const unused = await send(server, window, "in no Page");
  const again = await send(server, window, "added once more");

  await server.setClock(day(10, 2));
  await change(window, overnight.pageId, [], 1);
  await client.page.remove({ pageId: inTrash.pageId });
  await client.page.remove({ pageId: deleted.pageId });
  await client.trash.deleteForGood({ ids: [deleted.pageId] });

  const all = [
    inPage.id,
    overnight.id,
    inTrash.id,
    sameDay.id,
    deleted.id,
    unused,
    again,
  ].toSorted();
  await server.setClock(day(10, 25));
  await send(server, window, "added once more");
  await server.setClock(day(10, 31));
  expect(kept()).toEqual(all);

  // For good: only what is still in a Page, in a Version of one, or in the Trash.
  await server.setClock(day(11, 3));
  expect(kept()).toEqual([inPage.id, overnight.id, inTrash.id, again].toSorted());
  await server.setClock(day(12, 24));
  expect(kept()).toEqual([inPage.id, overnight.id, inTrash.id].toSorted());

  // The one that is held only by a Version comes back with it.
  const [, before] = await client.page.versions({ pageId: overnight.pageId });
  await client.page.restore({ pageId: overnight.pageId, versionId: before!.id });
  expect(await stateOf(window, overnight.id)).toBe("here");
  await client.trash.restore({ id: inTrash.pageId });
  expect(await stateOf(window, inTrash.id)).toBe("here");
});

test("one that a chat shows, as what Claude changed, stays as long as the chat does", async () => {
  const [server, window] = await start(day(10, 1));
  const { client } = window;
  const path = await makeRepo("garden");
  undo.push(() => rmSync(dirname(path), { recursive: true, force: true }));
  const { id: projectId } = await client.project.add({ path, name: "Garden" });
  const { id: pageId } = await client.page.create({ projectId, workspaceId: null, parentId: null });
  const [shown, read] = [await send(server, window, "beans"), await send(server, window, "peas")];
  await change(window, pageId, [picture(shown, "beans.png"), picture(read, "peas.png")]);
  const chat = await AgentChat.start(window, projectId);
  const { text } = await chat.calls("read", { page: pageId });
  const line = /^!.*beans\.png.*$/m.exec(text)![0];
  const passages = [{ old: line, new: "" }];
  expect(await chat.calls("edit", { edits: [{ page: pageId, passages }] })).toMatchObject({
    isError: false,
  });
  await client.page.remove({ pageId });
  await client.trash.deleteForGood({ ids: [pageId] });

  // What it only read is gone with the Page.
  await server.setClock(day(12, 1));
  expect(kept()).toEqual([shown]);
  await client.project.remove({ id: projectId });
  await server.setClock(day(12, 2));
  expect(kept()).toEqual([shown]);
  await client.trash.deleteForGood({ ids: [projectId] });
  await server.setClock(day(12, 3));
  expect(kept()).toEqual([]);
});

/** Changes the server's database while it runs, as no one should. */
function meddle(sql: string): void {
  const db = new DatabaseSync(join(dataDir, "loom.db"));
  db.exec(sql);
  db.close();
}

test("nothing is removed while a Version can't be read, and what was is removed once it can", async () => {
  const [server, window] = await start(day(10, 1));
  const unused = await send(server, window, "in no Page");
  const pageId = await newPage(window);
  await change(window, pageId, [{ type: "paragraph" }]);
  await server.setClock(day(10, 2));
  await change(window, pageId, [{ type: "paragraph" }]);
  await server.setClock(day(10, 3));

  meddle(
    "ALTER TABLE page_versions ADD COLUMN was BLOB; UPDATE page_versions SET was = content; UPDATE page_versions SET content = x'00ff00ff' WHERE content IS NOT NULL",
  );
  await server.setClock(day(12, 1));
  expect(kept()).toEqual([unused]);

  meddle("UPDATE page_versions SET content = was");
  await server.setClock(day(12, 2));
  expect(kept()).toEqual([]);
});

test("nothing is removed while a damaged database is kept, which may name some", async () => {
  const [server, window] = await start(day(10, 1));
  const unused = await send(server, window, "in no Page");
  const aside = join(dataDir, "loom.db.damaged-2026-10-01T08-00-00Z");
  writeFileSync(aside, "no database");
  await server.setClock(day(12, 1));
  expect(kept()).toEqual([unused]);
  rmSync(aside);
  await server.setClock(day(12, 2));
  expect(kept()).toEqual([]);
});

test("nothing is removed from a database a newer Loom has written to", async () => {
  const [first, window] = await start(day(10, 1));
  const unused = await send(first, window, "in no Page");
  await first.stop();
  const db = new DatabaseSync(join(dataDir, "loom.db"));
  db.exec("CREATE TABLE things_of_later (id TEXT); PRAGMA user_version = 999");
  db.close();
  const [server] = await start(day(12, 1));
  await server.setClock(day(12, 2));
  expect(kept()).toEqual([unused]);
});

test("a file the database doesn't know is new: it isn't removed for 30 days", async () => {
  mkdirSync(join(dataDir, "attachments"));
  const id = idOf("from before a restore");
  writeFileSync(join(dataDir, "attachments", id), "from before a restore");
  writeFileSync(join(dataDir, "attachments", "notes.txt"), "the person's");
  const [server, window] = await start(day(10, 1));
  await vi.waitFor(async () => expect(await stateOf(window, id)).toBe("here"));
  await server.setClock(day(10, 30));
  expect(kept()).toEqual([id, "notes.txt"].toSorted());
  await server.setClock(day(11, 3));
  expect(kept()).toEqual(["notes.txt"]);
});

// ---------------------------------------------------------------- Search

test("Search finds a Page by the names of its Attachments, and by their captions", async () => {
  const [server, window] = await start();
  const { client } = window;
  const pageId = await newPage(window);
  const id = await send(server, window, "the beans");
  const found = async (text: string) => {
    const { results } = await client.search.find({ text, projectId: null, recent: [], after: 0 });
    return results.map(({ id: page, passage }) => [page, passage]);
  };
  expect(await found("Übergabe")).toEqual([]);
  await change(window, pageId, [
    file(id, "Wohnungsübergabe 2026.pdf"),
    picture(id, "IMG_4711.jpg", "The kitchen before"),
  ]);
  expect(await found("übergabe")).toEqual([[pageId, "Wohnungsübergabe 2026.pdf"]]);
  expect(await found("IMG_4711")).toEqual([[pageId, "IMG_4711.jpg"]]);
  expect(await found("kitchen")).toEqual([[pageId, "The kitchen before"]]);
  await change(window, pageId, [], 2);
  expect(await found("übergabe")).toEqual([]);
});
