// A chat in a Project without a repository, over the wire: it has its Pages, the web
// and the person's MCP servers, and nothing that runs a command or opens a file
// (docs/adr/0007-agents-see-one-project.md). What it has is written down with it, so
// neither a restart, another permission mode nor a repository added later changes it.

import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { permissionMode, type Session, type TranscriptEvent } from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { AgentChat } from "../testing/fake-agent.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { writtenPage } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let root: string;
let server: SpawnedServer;
let loom: WsClient;
beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "loom-pages-and-web-"));
  await start();
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  rmSync(root, { recursive: true, force: true });
});

async function start() {
  server = await spawnServer(["--agent", "fake"], { dataDir: join(root, "data") });
  loom = await connectClient(server);
}

async function sessionsNow(): Promise<Session[]> {
  const events = await loom.client.session.list();
  const first = await events.next();
  await events.return?.();
  return (first.value as { data: Session[] }).data;
}

/** One call for each way to run a command or open a file. */
const waysIn = [
  "shell echo hi",
  "write notes.txt hi",
  "edit the readme",
  "agent shell echo hi",
  "skill shell echo hi",
];

/** What came of a turn's one tool call. */
const resultIn = (events: TranscriptEvent[]) => {
  const result = events.find((event) => event.type === "tool-result");
  return result && { isError: result.isError, output: result.output };
};

async function hasNoWayIn(chat: AgentChat) {
  for (const way of waysIn) {
    const events = await chat.say(way);
    expect({ way, ...resultIn(events) }).toEqual({
      way,
      isError: true,
      output: expect.stringContaining("No such tool available"),
    });
    expect(events.some(({ type }) => type === "waiting")).toBe(false);
  }
}

test.each(permissionMode.options)(
  "it runs no command and opens no file, in the mode %s",
  async (mode) => {
    const { id } = await loom.client.project.add({ name: "House move" });
    const chat = await AgentChat.start(loom, id, mode);
    await hasNoWayIn(chat);
    // It works in a folder of Loom's own, and leaves nothing there.
    expect(readdirSync(join(server.dataDir, "no-files"))).toEqual([]);
  },
);

test("its agent works on the Project's Pages", async () => {
  const { id: projectId } = await loom.client.project.add({ name: "Garden" });
  const page = await writtenPage(loom, { projectId }, "Beds", ["Beans by the wall"]);
  const chat = await AgentChat.start(loom, projectId);
  expect((await chat.calls("find", { words: "beans" })).pages).toEqual([
    { id: page.id, title: "Beds" },
  ]);
});

test("a repository added later changes nothing for a chat that is there, also after a restart", async () => {
  const { id: projectId } = await loom.client.project.add({ name: "Blog" });
  const made = await loom.client.session.create({
    projectId,
    permissionMode: "full-access",
    text: "hello",
  });
  expect(made.toolSet).toBe("pages-and-web");
  await AgentChat.of(loom, made);
  const path = await makeRepo("blog", "main", root);
  writeFileSync(join(path, "logo.png"), "");
  await loom.client.project.addRepository({ id: projectId, path });
  await hasNoWayIn(await AgentChat.of(loom, made));

  // Its agent is gone with the server, and is resumed.
  loom.close();
  await server.stop();
  await start();
  await hasNoWayIn(await AgentChat.of(loom, made));
  expect((await sessionsNow()).find(({ id }) => id === made.id)?.toolSet).toBe("pages-and-web");
  // Nor does a message take a picture from the repository into it.
  await expect(
    loom.client.session.send({
      sessionId: made.id,
      text: "look",
      images: [{ name: "logo.png", path: "logo.png" }],
    }),
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });

  const next = await loom.client.session.create({
    projectId,
    permissionMode: "full-access",
    text: "hello",
  });
  expect(next.toolSet).toBe("everything");
  const events = await (await AgentChat.of(loom, next)).say("write notes.txt hi");
  expect(resultIn(events)?.isError).toBe(false);
  expect(existsSync(join(path, "notes.txt"))).toBe(true);
});

test("what is in a file sent with a message reaches the agent, and the chat names it", async () => {
  const { id: projectId } = await loom.client.project.add({ name: "Trip" });
  const made = await loom.client.session.create({
    projectId,
    text: "What do I pack?",
    files: [{ kind: "text", name: "list.txt", text: "Boots" }],
  });
  const first = await turnOf(made);
  expect(first).toContainEqual({
    type: "user-message",
    text: "What do I pack?",
    files: ["list.txt"],
  });
  expect(first).toContainEqual(
    expect.objectContaining({ text: "You said: What do I pack? [list.txt: Boots]" }),
  );
  const chat = await AgentChat.of(loom, made);
  await loom.client.session.send({
    sessionId: made.id,
    text: "And this?",
    images: [{ name: "map.png", mediaType: "image/png", data: "aGk=" }],
    files: [{ kind: "pdf", name: "ticket.pdf", data: "JVBERi0=" }],
  });
  // The next turn is read with the one after it.
  const events = await chat.say("hello");
  expect(events).toContainEqual(
    expect.objectContaining({ text: "You said: And this? [1 image] [ticket.pdf, a PDF]" }),
  );
});

async function turnOf({ id }: Session): Promise<TranscriptEvent[]> {
  const stream = await loom.client.session.subscribe({ sessionId: id });
  const seen: TranscriptEvent[] = [];
  for await (const event of stream) {
    if (event.type === "snapshot") seen.push(...event.data.entries.map((entry) => entry.event));
    else if (event.data.type === "entry") seen.push(event.data.entry.event);
    if (seen.at(-1)?.type === "turn-ended") break;
  }
  return seen;
}
