// Typing that couldn't be sent: kept on its device through a reload, sent once,
// and put into the Page beside what others wrote meanwhile.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import type { Page } from "@loom/contract";
import { wordsToCopy, type Unsent } from "@loom/pages";
import { Device, PageWindow, type Line } from "../testing/page-window.ts";
import { pdfOf } from "../testing/pdf.ts";
import { change as putOnTop, file, picture, send } from "../testing/send-attachment.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"], { clock: new Date(2026, 9, 1, 9) });
});
afterAll(async () => {
  await server?.stop();
});

const toClose: (() => void)[] = [];
afterEach(() => {
  for (const close of toClose.splice(0)) close();
});

async function connect(to = server): Promise<WsClient> {
  const connected = await connectClient(to);
  toClose.push(connected.close);
  return connected;
}

async function open(loom: WsClient, pageId: string, device?: Device): Promise<PageWindow> {
  const window = new PageWindow(loom, pageId, device);
  toClose.push(() => window.sync.close());
  await vi.waitFor(() => expect(window.isOpen).toBe(true));
  return window;
}

async function newPage({ client }: WsClient): Promise<Page> {
  const { id: projectId } = await client.project.add({ name: "Garden" });
  return client.page.create({ projectId, workspaceId: null, parentId: null });
}

/** What the server has now, a line for each block. */
async function said({ client }: WsClient, pageId: string) {
  const [newest] = await client.page.versions({ pageId });
  const { content } = await client.page.version({ pageId, versionId: newest!.id });
  const lines = (content.doc["content"] as { content?: { text?: string }[] }[]).map((block) =>
    (block.content ?? []).map(({ text }) => text ?? "").join(""),
  );
  return { title: content.title, icon: content.icon, text: lines.join("\n") };
}

const says = (loom: WsClient, pageId: string, text: string) =>
  vi.waitFor(async () => expect((await said(loom, pageId)).text).toBe(text), { timeout: 4000 });

/** A window without a connection, on a Page that says `words`. */
async function offline(words: string) {
  const loom = await connect();
  const page = await newPage(loom);
  const device = new Device();
  const lost = await connect();
  const window = await open(lost, page.id, device);
  window.type(words);
  await says(loom, page.id, words);
  lost.close();
  return { loom, page, device, window };
}

const toCopy = (unsent: Unsent) =>
  wordsToCopy(unsent, (to) => `<${to.kind === "page" ? to.id : to.kind}>`);

const nothingKept = (device: Device) =>
  vi.waitFor(() => expect([...device.kept.keys()]).toEqual([]), { timeout: 4000 });

test("what was typed without a connection is kept through a reload, and sent beside what others wrote", async () => {
  const { loom, page, device, window } = await offline("Bread");
  window.type(", milk");
  window.newLine();
  window.type("and eggs");
  window.retitle("Shopping");
  window.sync.pickIcon("🥖");
  window.reload();
  const other = await open(loom, page.id);
  other.putCaret(1);
  other.type("Butter, ");
  await says(loom, page.id, "Butter, Bread");

  device.sendGone(loom, page.id);
  await nothingKept(device);
  expect(await said(loom, page.id)).toEqual({
    title: "Shopping",
    icon: "🥖",
    text: "Butter, Bread, milk\nand eggs",
  });
  await vi.waitFor(() => expect(other.text).toBe("Butter, Bread, milk\nand eggs"));
});

test("typing around a picture and a PDF is kept and sent, and so is one that was put in", async () => {
  const loom = await connect();
  const page = await newPage(loom);
  const device = new Device();
  const pdf = await send(server, loom, pdfOf(["Rye and barley"]));
  const before = [picture("ab".repeat(32), "loaf.jpg", "The loaf"), file(pdf, "Recipe.pdf")];
  await putOnTop(loom, page.id, before);
  const lost = await connect();
  const window = await open(lost, page.id, device);
  lost.close();
  window.putCaret(window.state.doc.content.size - 1);
  window.type("Bread, milk");
  window.insert(picture("cd".repeat(32), "milk.jpg"));
  window.reload();
  expect(device.unsent.map(toCopy)).toEqual(["Bread, milk"]);
  const other = await open(loom, page.id);
  other.putCaret(other.state.doc.content.size - 1);
  other.type("Two: ");
  await vi.waitFor(async () => expect((await said(loom, page.id)).text).toContain("Two: "));

  device.sendGone(loom, page.id);
  await nothingKept(device);
  await vi.waitFor(() =>
    expect(
      other.state.doc.children.map(({ attrs, textContent }) => attrs["name"] ?? textContent),
    ).toEqual(["loaf.jpg", "Recipe.pdf", "Two: Bread, milk", "milk.jpg"]),
  );
  // Search has the PDF through the text as it is now, once a process of its own has read it.
  await vi.waitFor(
    async () => {
      const { results } = await loom.client.search.find({
        text: "rye barley milk",
        projectId: null,
        recent: [],
      });
      expect(results.filter(({ id }) => id === page.id)).toMatchObject([
        { file: { name: "Recipe.pdf" } },
      ]);
    },
    { timeout: 20_000 },
  );
});

test("what is waiting is kept after a second, and no longer once it is sent", async () => {
  const { loom, page, device, window } = await offline("Bread");
  expect(device.unsent).toEqual([]);
  window.type(", milk");
  await vi.waitFor(() => expect(device.unsent.map(toCopy)).toEqual(["Bread, milk"]));
  window.type(" and eggs");
  await vi.waitFor(() => expect(device.unsent.map(toCopy)).toEqual(["Bread, milk and eggs"]));

  window.connection = loom;
  await says(loom, page.id, "Bread, milk and eggs");
  await nothingKept(device);
});

test("whoever needs the last words on the server can wait for them, or hears that they can't go", async () => {
  const loom = await connect();
  const page = await newPage(loom);
  const window = await open(loom, page.id);
  expect(await window.sync.sent()).toBe(true);
  window.retitle("Shears");
  window.type("Oil them");
  expect(await window.sync.sent()).toBe(true);
  expect(await said(loom, page.id)).toMatchObject({ title: "Shears", text: "Oil them" });
  window.line = "cut";
  window.type(" well");
  expect(await window.sync.sent()).toBe(false);
  window.line = "good";
  await says(loom, page.id, "Oil them well");
});

test("a connection that says nothing more has words kept too, after hearing others", async () => {
  const loom = await connect();
  const page = await newPage(loom);
  const device = new Device();
  const window = await open(await connect(), page.id, device);
  const other = await open(loom, page.id);
  other.type("Bread");
  await vi.waitFor(() => expect(window.text).toBe("Bread"));
  window.line = "silent";
  window.type("Buy: ");
  await vi.waitFor(() => expect(device.unsent.map(toCopy)).toEqual(["Buy: Bread"]), {
    timeout: 3000,
  });
  window.reload();
  device.sendGone(loom, page.id);
  await says(loom, page.id, "Buy: Bread");
  await nothingKept(device);
});

test("a change whose answer was lost is sent again, and made once", async () => {
  const loom = await connect();
  const page = await newPage(loom);
  const device = new Device();
  const window = await open(await connect(), page.id, device);
  // Nothing of it comes back, by whichever way.
  window.line = "answers-lost";
  window.connection.close();
  const other = { client: loom.client, socket: loom.socket, close: () => {} };
  window.connection = other;
  window.retitle("Beds");
  await vi.waitFor(async () => expect((await said(loom, page.id)).title).toBe("Beds"));
  await loom.client.page.update({ pageId: page.id, client: "another", title: "Borders" });
  window.line = "good";
  // It has heard that its title was taken, and the other one after it.
  await vi.waitFor(() => expect(window.title).toBe("Borders"), { timeout: 4000 });
  expect((await said(loom, page.id)).title).toBe("Borders");

  window.line = "answers-lost";
  window.type("Beans");
  await says(loom, page.id, "Beans");
  window.type(" and peas");
  window.line = "good";
  await says(loom, page.id, "Beans and peas");
  await nothingKept(device);
});

test("a reload in the middle of sending sends nothing twice, and leaves nothing out", async () => {
  const loom = await connect();
  const page = await newPage(loom);
  const sendings: [(window: PageWindow) => void, object][] = [
    [(window) => window.type("Beans"), { text: "Beans" }],
    [(window) => window.retitle("Beds"), { title: "Beds" }],
    [(window) => window.sync.pickIcon("🌱"), { icon: "🌱" }],
  ];
  const device = new Device();
  for (const [change, arrived] of sendings) {
    const window = await open(await connect(), page.id, device);
    window.line = "answers-lost";
    change(window);
    await vi.waitFor(async () => expect(await said(loom, page.id)).toMatchObject(arrived));
    window.type(" more");
    window.reload();
  }
  // Someone else changes all of it before the device is back.
  await loom.client.page.update({ pageId: page.id, client: "another", title: "Borders" });
  await loom.client.page.setIcon({ pageId: page.id, icon: "🌷" });

  device.sendGone(loom, page.id);
  await nothingKept(device);
  const { text, ...rest } = await said(loom, page.id);
  expect(rest).toEqual({ title: "Borders", icon: "🌷" });
  expect(text.match(/Beans/g)).toHaveLength(1);
  expect(text.match(/more/g)).toHaveLength(3);
});

test("nothing more is taken from a copy that another one carries on", async () => {
  const { client } = await connect();
  const page = await newPage({ client } as WsClient);
  const write = (nth: number, version: number, text: string) =>
    client.page.write({
      pageId: page.id,
      client: "a copy",
      nth,
      version,
      steps: [
        { stepType: "replace", from: 1, to: 1, slice: { content: [{ type: "text", text }] } },
      ],
    });
  expect(await write(1, 0, "One")).toEqual({ accepted: true });
  // Sent again, it is known, also once others came after it.
  await client.page.write({
    pageId: page.id,
    client: "another",
    version: 1,
    steps: [{ stepType: "replace", from: 1, to: 2 }],
  });
  expect(await write(1, 0, "One")).toEqual({ accepted: true });
  expect((await said({ client } as WsClient, page.id)).text).toBe("ne");

  const end = () => client.page.endCopy({ pageId: page.id, client: "a copy" });
  expect(await end()).toEqual({ taken: 1 });
  await expect(write(2, 2, "Late")).rejects.toMatchObject({ code: "CONFLICT" });
  expect(await end()).toEqual({ taken: 1 });
  expect(await client.page.endCopy({ pageId: page.id, client: "unheard of" })).toEqual({
    taken: 0,
  });
});

test("two windows of one device keep and send their own words", async () => {
  const { loom, page, device, window } = await offline("Bread");
  const lost = await connect();
  const beside = await open(lost, page.id, device);
  lost.close();
  window.type(", milk");
  beside.putCaret(1);
  beside.type("Buy: ");
  await vi.waitFor(() =>
    expect(device.unsent.map(toCopy).toSorted()).toEqual(["Bread, milk", "Buy: Bread"]),
  );
  // One comes back while the other is still away.
  window.connection = loom;
  await says(loom, page.id, "Bread, milk");
  await vi.waitFor(() => expect(device.unsent.map(toCopy)).toEqual(["Buy: Bread"]));
  beside.reload();
  device.sendGone(loom, page.id);
  await says(loom, page.id, "Buy: Bread, milk");
  await nothingKept(device);
});

test(
  "weeks later, when the single changes are gone, the words still get in",
  { timeout: 20_000 },
  async () => {
    await server.setClock(new Date(2026, 9, 1, 9));
    const { loom, page, device, window } = await offline("Bread, milk");
    const reloaded = await open(await connect(), page.id, device);
    reloaded.line = "answers-lost";
    reloaded.putCaret(1);
    reloaded.type("Buy: ");
    await says(loom, page.id, "Buy: Bread, milk");
    reloaded.line = "cut";
    reloaded.type("fresh ");
    reloaded.reload();
    window.putCaret(6);
    window.type(" and butter");
    await vi.waitFor(() => expect(device.unsent).toHaveLength(2));

    await server.setClock(new Date(2026, 9, 3, 9));
    const other = await open(loom, page.id);
    other.putCaret(other.text.length + 1);
    other.newLine();
    other.type("Eggs");
    await says(loom, page.id, "Buy: Bread, milk\nEggs");
    other.sync.close();
    await server.setClock(new Date(2026, 11, 1, 9));
    expect(await loom.client.page.changesSince({ pageId: page.id, version: 1 })).toBeNull();

    // The one that stayed open goes on in a copy of its own.
    window.connection = loom;
    await says(loom, page.id, "Buy: Bread and butter, milk\nEggs");
    await vi.waitFor(() => expect(window.text).toBe("Buy: Bread and butter, milk\nEggs"));
    // Each line takes two places: where it starts and where it ends.
    window.putCaret(window.text.length + 2);
    window.type(", salted");
    await says(loom, page.id, "Buy: Bread and butter, milk\nEggs, salted");
    device.sendGone(loom, page.id);
    await nothingKept(device);
    expect((await said(loom, page.id)).text).toBe(
      "Buy: fresh Bread and butter, milk\nEggs, salted",
    );
  },
);

test("words typed in a passage that someone deleted meanwhile come back as a line of their own", async () => {
  const { loom, page, device, window } = await offline("Beans");
  const other = await open(loom, page.id);
  other.putCaret(6);
  other.newLine();
  other.type("Peas behind them");
  other.newLine();
  other.type("Corn");
  await says(loom, page.id, "Beans\nPeas behind them\nCorn");
  window.connection = loom;
  await vi.waitFor(() => expect(window.text).toBe("Beans\nPeas behind them\nCorn"));
  const second = await open(await connect(), page.id, device);

  // Two windows without a connection type in the line that goes: one stays, one is reloaded.
  for (const away of [window, second]) {
    away.connection = await connect();
    away.connection.close();
    away.line = "cut";
  }
  window.putCaret(12);
  window.type(", the sweet ones,");
  second.putCaret(24);
  second.type(" in May");
  await vi.waitFor(() => expect(device.unsent).toHaveLength(2));
  second.reload();
  other.erase("Peas behind them");
  await says(loom, page.id, "Beans\n\nCorn");
  other.eraseEmptyLine();
  await says(loom, page.id, "Beans\nCorn");

  window.connection = loom;
  window.line = "good";
  await says(loom, page.id, "Beans\nPeas, the sweet ones, behind them\nCorn");
  device.sendGone(loom, page.id);
  await says(
    loom,
    page.id,
    "Beans\nPeas behind them in May\nPeas, the sweet ones, behind them\nCorn",
  );
  await nothingKept(device);
});

test("a link to a Page made without a connection is kept, sent, and counts there", async () => {
  const { loom, page, device, window } = await offline("Sow ");
  const place = { projectId: page.projectId, workspaceId: null, parentId: null };
  const beans = await loom.client.page.create({ ...place, title: "Beans" });
  const linkedFrom = async () => {
    for await (const event of await loom.client.page.list()) {
      if (event.type !== "snapshot") continue;
      return event.data.filter(({ linksTo }) => linksTo.includes(beans.id)).map(({ id }) => id);
    }
    throw new Error("The stream ended");
  };
  window.link(beans.id);
  window.type(" in May");
  await vi.waitFor(() => expect(device.unsent.map(toCopy)).toEqual([`Sow <${beans.id}> in May`]));
  window.reload();
  expect(await linkedFrom()).toEqual([]);

  device.sendGone(loom, page.id);
  await nothingKept(device);
  expect(await linkedFrom()).toEqual([page.id]);
  expect((await open(loom, page.id)).links).toEqual([beans.id]);
});

test("a link alone in a line that someone deleted meanwhile comes back as one", async () => {
  const { loom, page, device, window } = await offline("Beans");
  const other = await open(loom, page.id);
  other.putCaret(6);
  other.newLine();
  other.type("x");
  await says(loom, page.id, "Beans\nx");
  window.connection = loom;
  await vi.waitFor(() => expect(window.text).toBe("Beans\nx"));
  other.erase("x");
  await vi.waitFor(() => expect(window.text).toBe("Beans\n"));

  window.line = "cut";
  window.putCaret(8);
  window.link(page.id);
  await vi.waitFor(() => expect(device.unsent.map(toCopy)).toEqual([`<${page.id}>`]));
  other.eraseEmptyLine();
  await says(loom, page.id, "Beans");
  window.line = "good";
  await nothingKept(device);
  await vi.waitFor(() => expect(other.links).toEqual([page.id]));
  expect(other.text).toBe("Beans\n");
});

test("words for a Page in the Trash go into it there", async () => {
  const { loom, page, device, window } = await offline("Bread");
  window.type(", milk");
  window.retitle("Shopping");
  window.sync.pickIcon("🥖");
  window.reload();
  await loom.client.page.remove({ pageId: page.id });
  device.sendGone(loom, page.id);
  await nothingKept(device);
  await loom.client.trash.restore({ id: page.id });
  expect(await said(loom, page.id)).toEqual({
    title: "Shopping",
    icon: "🥖",
    text: "Bread, milk",
  });
});

test("words for a Page that is gone for good stay on the device, to copy", async () => {
  const { loom, page, device, window } = await offline("Bread");
  const reloaded = await open(await connect(), page.id, device);
  reloaded.line = "cut";
  reloaded.putCaret(6);
  reloaded.newLine();
  reloaded.type("Milk");
  reloaded.retitle("Shopping");
  reloaded.reload();
  window.type(" and butter");
  await vi.waitFor(() => expect(device.unsent).toHaveLength(2));
  await loom.client.page.remove({ pageId: page.id });
  await loom.client.trash.deleteForGood({ ids: [page.id] });

  window.connection = loom;
  await vi.waitFor(() => expect(window.stopped).toBe("gone"), { timeout: 4000 });
  const senders = device.sendGone(loom, page.id);
  await vi.waitFor(() =>
    expect(senders.map(({ stopped }) => stopped)).toEqual(senders.map(() => "gone")),
  );
  expect(device.unsent.map(toCopy).toSorted()).toEqual(["Bread and butter", "Shopping\nMilk"]);
});

test(
  "typing goes on through a restart of Loom, and a reload while it is away",
  { timeout: 20_000 },
  async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "loom-pages-"));
    try {
      let own = await spawnServer(["--agent", "fake"], { dataDir });
      const before = await connect(own);
      const page = await newPage(before);
      const device = new Device();
      const window = await open(before, page.id, device);
      window.type("Beans");
      await says(before, page.id, "Beans");
      const reloaded = await open(before, page.id, device);
      await own.stop();
      window.type(" by the fence");
      reloaded.putCaret(1);
      reloaded.type("Sow ");
      reloaded.reload();

      own = await spawnServer(["--agent", "fake"], { dataDir });
      const after = await connect(own);
      window.connection = after;
      device.sendGone(after, page.id);
      await says(after, page.id, "Sow Beans by the fence");
      await vi.waitFor(() => expect(window.text).toBe("Sow Beans by the fence"));
      await nothingKept(device);
      await own.stop();
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  },
);

/** Numbers from a seed, so that a run that fails can be run again. */
function numbers(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
}

test.each([1, 2, 3])(
  "whatever breaks, each word arrives once (%i)",
  { timeout: 60_000 },
  async (seed) => {
    const next = numbers(seed);
    const loom = await connect();
    const page = await newPage(loom);
    const device = new Device();
    const lines: Line[] = ["good", "good", "cut", "answers-lost"];
    const typed: string[] = [];
    let windows = [await open(await connect(), page.id, device), await open(loom, page.id, device)];
    const pause = () => new Promise((resolve) => setTimeout(resolve, next(300)));
    for (let turn = 0; turn < 40; turn += 1) {
      const at = next(windows.length);
      const window = windows[at]!;
      window.line = lines[next(lines.length)]!;
      const word = `w${typed.length}`;
      typed.push(word);
      window.putCaret(1);
      if (next(3) === 0) window.newLine();
      window.type(`${word} `);
      if (next(4) === 0) await pause();
      if (next(6) !== 0) continue;
      window.reload();
      // Some of what goes on with its words is reloaded too, in the middle.
      let line: Line = lines[next(lines.length)]!;
      device.sendGone(loom, page.id, () => line);
      await pause();
      line = "gone";
      windows = windows.with(at, await open(await connect(), page.id, device));
    }
    for (const window of windows) window.line = "good";
    device.sendGone(loom, page.id);
    await vi.waitFor(
      async () => {
        const { text } = await said(loom, page.id);
        expect(text.split(/\s+/).filter(Boolean).toSorted()).toEqual(typed.toSorted());
        expect(windows.map((window) => window.text)).toEqual([text, text]);
        expect(device.unsent).toEqual([]);
      },
      { timeout: 20_000 },
    );
  },
);
