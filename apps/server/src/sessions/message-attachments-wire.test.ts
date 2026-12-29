// Pictures and files in the person's messages, over the wire: what the chat keeps of
// them and for how long, what its agent gets, and that a copy an agent reads by its path
// is there while it runs, and no longer.

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  attachmentUrl,
  fileMention,
  pageAddressOf,
  type Session,
  type TranscriptEvent,
} from "@loom/contract";
import { readPage } from "@loom/pages";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AgentChat } from "../testing/fake-agent.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { photo } from "../testing/message-attachments.ts";
import { pdfOf } from "../testing/pdf.ts";
import { idOf, send } from "../testing/send-attachment.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { standInClaude } from "../testing/stand-in-claude.ts";
import { writtenPage } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let dataDir: string;
let undo: (() => Promise<void> | void)[];
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-messages-"));
  undo = [];
});
afterEach(async () => {
  for (const step of undo.toReversed()) await step();
  rmSync(dataDir, { recursive: true, force: true });
});

const day = (month: number, date: number, hour = 9) => new Date(2026, month - 1, date, hour);

async function start(
  clock = day(10, 1),
  { agent = "fake", env = {} }: { agent?: "fake" | "claude"; env?: Record<string, string> } = {},
): Promise<[SpawnedServer, WsClient]> {
  const worktrees = join(dataDir, "worktrees");
  const server = await spawnServer(["--agent", agent, "--worktree-root", worktrees], {
    dataDir,
    clock,
    env,
  });
  undo.push(() => server.stop());
  const connected = await connectClient(server);
  undo.push(connected.close);
  return [server, connected];
}

/** With a repository, whose chats open files. */
async function projectWithFiles({ client }: WsClient, name = "boat"): Promise<string> {
  const path = await makeRepo(name);
  undo.push(() => rmSync(dirname(path), { recursive: true, force: true }));
  return (await client.project.add({ path, name })).id;
}
/** Without one: its chats have only Pages and the web. */
const projectOfPages = async ({ client }: WsClient) =>
  (await client.project.add({ name: "House move" })).id;

const zip = Buffer.from([0x50, 0x4b, 3, 4, 20, 0, 0, 0, 8, 0]);

/** The names in the folder of Attachments. */
const kept = () => readdirSync(join(dataDir, "attachments")).toSorted();
/** An agent's copies, by where they lie under the Session's folder. */
function copiesOf({ id }: Pick<Session, "id">): string[] {
  const folder = join(dataDir, "for-agents", id);
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((each) => each.isFile())
    .map(({ parentPath, name }) => join(parentPath, name))
    .toSorted();
}
const heard = (events: TranscriptEvent[]): string =>
  events
    .flatMap((event) => (event.type === "text" && event.kind !== "thinking" ? [event.text] : []))
    .join("\n");
const saidIn = (events: TranscriptEvent[]) =>
  events.filter((event) => event.type === "user-message");

/** The chat's whole Transcript, once its last turn has ended. */
const wholeOf = async (loom: WsClient, made: Pick<Session, "id">): Promise<TranscriptEvent[]> => {
  await AgentChat.of(loom, made);
  for await (const event of await loom.client.session.subscribe({ sessionId: made.id })) {
    if (event.type === "snapshot") return event.data.entries.map((entry) => entry.event);
  }
  throw new Error("The stream ended");
};

test("a picture and a file go with a message, are kept with the chat, and are in the backups", async () => {
  const [server, loom] = await start();
  const projectId = await projectWithFiles(loom);
  const [gauge, tides] = [await send(server, loom, photo), await send(server, loom, "High at 4")];
  const made = await loom.client.session.create({
    projectId,
    text: "How high is it?",
    attachments: [
      { id: gauge, name: "gauge 1.png" },
      { id: tides, name: "tides.txt" },
    ],
  });
  const events = await wholeOf(loom, made);
  expect(saidIn(events)).toEqual([
    {
      type: "user-message",
      text: "How high is it?",
      attachments: [
        { id: gauge, name: "gauge 1.png", size: photo.length, width: 1600, height: 1200 },
        { id: tides, name: "tides.txt", size: 9 },
      ],
    },
  ]);
  // The agent is shown the picture, and gets a copy of both that it can read.
  expect(heard(events)).toContain("How high is it?");
  expect(heard(events)).toContain("[1 image]");
  const copies = copiesOf(made);
  expect(copies.map((path) => readFileSync(path))).toEqual(
    expect.arrayContaining([photo, Buffer.from("High at 4")]),
  );
  expect(copies).toHaveLength(2);
  expect(heard(events)).toContain(copies.find((path) => path.endsWith("gauge 1.png"))!);
  // And not from the folder of all Projects.
  expect(heard(events)).not.toContain(join(dataDir, "attachments"));

  await loom.client.backup.make();
  expect(readdirSync(join(dataDir, "backups", "loom-attachments")).toSorted()).toEqual(
    [gauge, tides].toSorted(),
  );
});

test("an agent's copies go with it, and are back at the same paths when it goes on", async () => {
  const [server, loom] = await start();
  const projectId = await projectWithFiles(loom);
  const id = await send(server, loom, "High at 4");
  const attachments = [{ id, name: "tides.txt" }];
  const made = await loom.client.session.create({ projectId, text: "Keep", attachments });
  await AgentChat.of(loom, made);
  const before = copiesOf(made);
  expect(before).toHaveLength(1);
  loom.close();
  await server.stop();
  expect(copiesOf(made)).toEqual([]);

  const [again, back] = await start();
  expect(copiesOf(made)).toEqual([]);
  const chat = await AgentChat.of(back, made);
  await chat.say("And now?");
  expect(copiesOf(made)).toEqual(before);

  // It ends in the middle of its work, as in a crash.
  back.close();
  again.child.kill("SIGKILL");
  await new Promise((resolve) => again.child.once("exit", resolve));
  expect(copiesOf(made)).toEqual(before);
  await start();
  expect(copiesOf(made)).toEqual([]);
});

test.skipIf(process.platform === "win32")(
  "an agent opens the copies of its own chat, and of no other, whichever started first",
  async () => {
    const bin = mkdtempSync(join(tmpdir(), "loom-bin-"));
    undo.push(() => rmSync(bin, { recursive: true, force: true }));
    const [server, loom] = await start(day(10, 1), {
      agent: "claude",
      env: await standInClaude(bin),
    });
    /** A chat with full access in a Project of its own, with a file in its first message. */
    const chatWith = async (words: string) => {
      const projectId = await projectWithFiles(loom, words);
      const id = await send(server, loom, words);
      const made = await loom.client.session.create({
        projectId,
        text: "Keep this",
        attachments: [{ id, name: "notes.txt" }],
        permissionMode: "full-access",
      });
      const chat = await AgentChat.of(loom, made);
      const opens = async (path: string) => {
        const said = (await chat.say(`shell cat ${path}`)).findLast(
          ({ type }) => type === "tool-result",
        );
        return said?.type === "tool-result" && !said.isError;
      };
      return { opens, copy: copiesOf(made)[0]! };
    };
    const first = await chatWith("tides");
    const second = await chatWith("harbour");
    expect(readFileSync(first.copy, "utf8")).toBe("tides");
    expect(await first.opens(first.copy)).toBe(true);
    expect(await second.opens(second.copy)).toBe(true);
    expect(await second.opens(first.copy)).toBe(false);
    expect(await first.opens(second.copy)).toBe(false);
  },
);

test("a chat that opens no files gets what is in them, as far as it fits, and an address", async () => {
  const [server, loom] = await start();
  const projectId = await projectOfPages(loom);
  const lease = pdfOf(["Lease for the boat house"]);
  const named = async (name: string, bytes: Uint8Array | string) => ({
    name,
    id: await send(server, loom, bytes),
  });
  const large = Buffer.alloc(6 * 1024 * 1024);
  photo.copy(large);
  const attachments = [
    await named("gauge.png", photo),
    await named("lease.pdf", lease),
    await named("tides.txt", "High at 4"),
    await named("large.png", large),
    await named("long.txt", "Rope and paint.\n".repeat(20_000)),
    await named("boxes.zip", zip),
  ];
  const made = await loom.client.session.create({ projectId, text: "What is this?", attachments });
  const said = heard(await wholeOf(loom, made));
  expect(said).toContain("[1 image]");
  expect(said).toContain("[lease.pdf, a PDF]");
  expect(said).toContain("[tides.txt: High at 4]");
  // What isn't shown says so, and each has its address.
  for (const { id, name } of attachments) {
    const isShown = !/large|long|boxes/.test(name);
    const line = said.split("\n").find((each) => each.startsWith(`- ${name} (`));
    expect(line).toContain(attachmentUrl(id, name));
    expect([name, line!.includes("not shown here")]).toEqual([name, !isShown]);
  }
  expect(existsSync(join(dataDir, "for-agents", made.id))).toBe(false);

  // By that alone it reads the rest, and puts one into a Page.
  const chat = await AgentChat.of(loom, made);
  const [gauge, , , , long] = attachments;
  const address = attachmentUrl(long!.id, long!.name);
  const read = await chat.calls("read", { attachment: address });
  expect(read).toMatchObject({ isError: false, pages: undefined });
  expect(read.text).toContain("From a message of the person's.");
  expect(read.text).toContain("Rope and paint.");
  expect(read.text).toContain("Part 1 of ");
  const text = `![At low water](${attachmentUrl(gauge!.id, gauge!.name)})`;
  const page = await chat.calls("create", { pages: [{ title: "Gauge", text }] });
  expect(page.isError).toBe(false);
  expect(await documentOf(loom, page.pages![0]!.id)).toContain(gauge!.id);

  // Another chat has seen none of them.
  const other = await AgentChat.start(loom, projectId);
  const refused = await other.calls("read", { attachment: address });
  expect(refused).toMatchObject({ isError: true });
  expect(refused.text).toContain("No message of the person's in this chat came with that");
  expect((await other.calls("read", {})).text).toContain("Name the Page to read");
});

async function documentOf({ client }: WsClient, pageId: string): Promise<string> {
  for await (const event of await client.page.subscribe({ pageId })) {
    if (event.type === "snapshot") return JSON.stringify(readPage(event.data.doc).toJSON());
  }
  throw new Error("The stream ended");
}

test("an agent puts one into a Page by the path of its copy", async () => {
  const [server, loom] = await start();
  const projectId = await projectWithFiles(loom);
  const attachments = [{ id: await send(server, loom, photo), name: "gauge 1.png" }];
  const made = await loom.client.session.create({ projectId, text: "Keep this", attachments });
  const chat = await AgentChat.of(loom, made);
  const [path] = copiesOf(made);
  const pages = [{ title: "Gauge", text: `![](<${path}>)` }];
  const placed = await chat.calls("create", { pages });
  expect(placed.isError).toBe(false);
  expect(await documentOf(loom, placed.pages![0]!.id)).toContain(attachments[0]!.id);
  const other = await AgentChat.start(loom, projectId);
  expect((await other.calls("create", { pages })).isError).toBe(true);
});

test("a message can be a picture alone, and one Loom doesn't have is refused before anything starts", async () => {
  const [server, loom] = await start();
  const projectId = await projectOfPages(loom);
  const id = await send(server, loom, photo);
  const made = await loom.client.session.create({
    projectId,
    text: " ",
    attachments: [{ id, name: "gauge.png" }],
  });
  expect(made.title).toBe("gauge.png");
  expect(saidIn(await wholeOf(loom, made))).toMatchObject([{ text: "", attachments: [{ id }] }]);
  await expect(loom.client.session.create({ projectId, text: " " })).rejects.toMatchObject({
    code: "BAD_REQUEST",
  });
  const missing = { projectId, text: "Look", attachments: [{ id: idOf("no"), name: "no.png" }] };
  await expect(loom.client.session.create(missing)).rejects.toThrow("no.png isn't in Loom");
  for (const name of ["../a.png", "a/b.png"]) {
    const attachments = [{ id, name }];
    await expect(
      loom.client.session.create({ projectId, text: "Look", attachments }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  }
  const sessions = await loom.client.session.list();
  const { value } = await sessions.next();
  expect(value).toMatchObject({ type: "snapshot", data: [{ id: made.id }] });
  await sessions.return();
});

test("one message brings a Page in its words, words of a Page, a picture and a file", async () => {
  const [server, loom] = await start();
  const projectId = await projectWithFiles(loom);
  const elsewhere = await writtenPage(loom, { projectId: await projectOfPages(loom) }, "Mooring");
  const attachments = [
    { id: await send(server, loom, photo), name: "gauge 1.png" },
    { id: await send(server, loom, "High at 4"), name: "tides.txt" },
  ];
  const text = "Compare Mooring with these";
  const mentions = [{ pageId: elsewhere.id, at: { from: 8, to: 15 } }];
  const passages = [{ pageId: elsewhere.id, words: "Two lines at the stern" }];
  const along = { attachments, mentions, passages };
  const chat = await AgentChat.start(loom, projectId);
  await chat.say(text, along);
  const created = await loom.client.session.create({ projectId, text, ...along });
  for (const made of [chat, created]) {
    const events = await wholeOf(loom, made);
    expect(saidIn(events).at(-1)).toMatchObject({ text, ...along });
    const said = heard(events);
    // The Page's address stands where its name did, whatever comes before the words.
    expect(said).toContain(`Compare ${pageAddressOf(elsewhere.id)} with these`);
    expect(said).toContain("Two lines at the stern");
    expect(copiesOf(made).some((path) => path.endsWith("tides.txt"))).toBe(true);
    expect(said).toContain("[1 image]");
    const reads = await (await AgentChat.of(loom, made)).calls("read", { page: elsewhere.id });
    expect(reads.isError).toBe(false);
  }
});

test("one in a message from long ago stays, and goes once nothing holds it", async () => {
  const [server, loom] = await start(day(3, 1));
  const { client } = loom;
  const projectId = await projectOfPages(loom);
  const [sent, unsent] = [await send(server, loom, photo), await send(server, loom, "never sent")];
  const attachments = [{ id: sent, name: "gauge.png" }];
  const made = await client.session.create({ projectId, text: "In March", attachments });
  await AgentChat.of(loom, made);
  await server.setClock(day(3, 20));
  expect(kept()).toEqual([sent, unsent].toSorted());
  await server.setClock(day(9, 1));
  expect(kept()).toEqual([sent]);
  const response = await fetch(`${server.origin}${attachmentUrl(sent, "gauge.png")}`, {
    headers: { cookie: server.cookie },
  });
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/png");

  // In the Trash it can still come back.
  await client.project.remove({ id: projectId });
  await server.setClock(day(9, 2));
  expect(kept()).toEqual([sent]);
  await client.trash.deleteForGood({ ids: [projectId] });
  await server.setClock(day(9, 3));
  expect(kept()).toEqual([]);
});

test("one of a Workspace's first message waits with it, over a restart and for as long as it takes", async () => {
  const [server, loom] = await start(day(3, 1));
  const projectId = await projectWithFiles(loom);
  const { client } = loom;
  await client.project.update({ id: projectId, setupCommand: "exit 3" });
  const id = await send(server, loom, photo);
  const attachments = [{ id, name: "gauge.png" }];
  const elsewhere = await writtenPage(loom, { projectId: await projectOfPages(loom) }, "Mooring");
  const mentions = [{ pageId: elsewhere.id, at: { from: 14, to: 21 } }];
  const passages = [{ pageId: elsewhere.id, words: "Two lines at the stern" }];
  const text = "Draw this for Mooring";
  const made = await client.workspace.create({ projectId, text, attachments, mentions, passages });
  await expect(
    client.workspace.create({ projectId, name: "No message", passages }),
  ).rejects.toThrow("Input validation failed");
  const failed = async ({ client: at }: WsClient) => {
    for await (const event of await at.workspace.subscribe({ workspaceId: made.id })) {
      const { state } = event.type === "snapshot" ? event.data.workspace : { state: "" };
      if (state === "setup-failed") return;
      if (event.type === "delta" && event.data.type === "workspace") {
        if (event.data.workspace.state === "setup-failed") return;
      }
    }
  };
  await failed(loom);
  await server.setClock(day(5, 1));
  expect(kept()).toEqual([id]);
  loom.close();
  await server.stop();

  const [, back] = await start(day(5, 2));
  await back.client.workspace.startAnyway({ workspaceId: made.id });
  const chat = await AgentChat.inWorkspace(back, made.id);
  const events = await wholeOf(back, chat);
  expect(saidIn(events)).toMatchObject([
    {
      text,
      attachments: [{ id }],
      mentions: [{ ...mentions[0], title: "Mooring" }],
      passages: [{ ...passages[0], title: "Mooring" }],
    },
  ]);
  expect(heard(events)).toContain("[1 image]");
  // The right came with the message, though that waited.
  expect((await chat.calls("read", { page: elsewhere.id })).isError).toBe(false);
});

test("a file from before messages had Attachments shows in its message, and stays where it is", async () => {
  const [server, loom] = await start(day(3, 1));
  const projectId = await projectOfPages(loom);
  const folder = join(dataDir, "uploads", "0b9e6f1c-5a53-4a4c-9d0e-0d5a0f3c7c11");
  mkdirSync(folder, { recursive: true });
  const path = join(folder, "tide tables.txt");
  writeFileSync(path, "High at 4");
  const chat = await AgentChat.start(loom, projectId);
  await chat.say(`${fileMention(path)}\n\nWhen is it high?`);
  await chat.say(`${fileMention(join(dirname(folder), "gone", "b.txt"))}\n\nAnd this?`);
  loom.close();
  await server.stop();

  const [again, back] = await start(day(3, 2));
  const id = idOf("High at 4");
  await vi.waitFor(async () => {
    const [, asked, gone] = saidIn(await wholeOf(back, chat));
    expect(asked).toMatchObject({ attachments: [{ id, name: "tide tables.txt", size: 9 }] });
    expect(gone).not.toHaveProperty("attachments");
  });
  // Its own copy stays, and so does what a chat may do with its path.
  expect(readFileSync(path, "utf8")).toBe("High at 4");
  await again.setClock(day(9, 1));
  expect(kept()).toEqual([id]);
  const resumed = await AgentChat.of(back, chat);
  const pages = [{ title: "Tides", text: `![](<${path}>)` }];
  expect((await resumed.calls("create", { pages })).isError).toBe(false);
});
