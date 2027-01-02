// What the windows read that take Claude's pictures, over the wire: the person's Pages, or
// those of the copy a chat tries something out on. They change nothing, and their key is good
// for no longer than the pictures take.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { attachmentPartUrl, attachmentUrl, pageAddressOf } from "@loom/contract";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { TakePictures } from "../blocks/pictures.ts";
import { startLoomServer, type LoomServer } from "../server.ts";
import { did } from "../testing/claude-calls.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { change, file, send } from "../testing/send-attachment.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let dataDir: string;
let server: LoomServer;
let loom: WsClient;
/** What a window does, in the place of the desktop app's. */
let inWindow: (window: WsClient, page: { id: string; cookie: string }) => Promise<void>;

const signedIn = (key: string) => ({
  port: server.port,
  origin: `http://127.0.0.1:${server.port}`,
  cookie: `loom_session_${server.port}=${key}`,
});

const takePictures: TakePictures = async (id, _what, key) => {
  const as = signedIn(key);
  const window = await connectClient(as);
  try {
    await inWindow(window, { id, cookie: as.cookie });
  } finally {
    window.close();
  }
  return { pictures: [{ view: "light", data: "iVBORw0KGgo=" }], troubles: [], parts: 1 };
};

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-pictures-"));
  server = await startLoomServer({
    port: 0,
    dataDir,
    webRoot: dataDir,
    agent: "fake",
    takePictures,
  });
  loom = await connectClient(signedIn(server.credentials.secret));
});
afterAll(async () => {
  loom?.close();
  await server?.close();
  rmSync(dataDir, { recursive: true, force: true });
});

async function titlesIn({ client }: WsClient): Promise<string[]> {
  for await (const event of await client.page.list()) {
    if (event.type === "snapshot") return event.data.map(({ title }) => title);
  }
  throw new Error("The stream ended");
}

test("a picture of a tried out Page is taken of the copy, whose Pages nobody else sees", async () => {
  const { id: projectId } = await loom.client.project.add({ name: "Garden" });
  const chat = await AgentChat.start(loom, projectId);
  const beds = (await did(chat, "create", { pages: [{ title: "Beds" }] })).pages![0]!.id;
  const seen: string[][] = [];
  inWindow = async (window) => void seen.push(await titlesIn(window));

  const tried = await did(chat, "try_out", {
    steps: [
      { tool: "create", input: { pages: [{ title: "Tried bed" }] } },
      { tool: "read", input: { page: "/pages/new-1", look: true } },
    ],
  });
  expect(tried.text).toContain("[image]");
  expect(seen[0]).toEqual(expect.arrayContaining(["Beds", "Tried bed"]));
  expect(await titlesIn(loom)).not.toContain("Tried bed");

  // A later call that goes on with the copy still sees it, and the Page itself is the person's.
  await did(chat, "try_out", {
    goOn: true,
    steps: [{ tool: "read", input: { page: "/pages/new-1", look: true } }],
  });
  expect(seen[1]).toContain("Tried bed");
  await did(chat, "read", { page: pageAddressOf(beds), look: true });
  expect(seen[2]).toContain("Beds");
  expect(seen[2]).not.toContain("Tried bed");
});

test("a window for pictures changes nothing, in the copy as little as in the person's Loom", async () => {
  const { id: projectId } = await loom.client.project.add({ name: "Kitchen" });
  const chat = await AgentChat.start(loom, projectId);
  const person = signedIn(server.credentials.secret);
  const notes = await send(person, loom, "Two eggs");
  const page = (await did(chat, "create", { pages: [{ title: "Cake" }] })).pages![0]!.id;
  await change(loom, page, [file(notes, "notes.txt")]);
  let windows = 0;
  let last = "";
  inWindow = async ({ client }, { id, cookie }) => {
    windows += 1;
    last = cookie;
    const pie = { projectId, workspaceId: null, parentId: null, title: "Pie" };
    await expect(client.page.create(pie)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const headers = { cookie, origin: person.origin };
    const shown = await fetch(`${person.origin}${attachmentUrl(notes, "notes.txt")}`, { headers });
    expect(await shown.text()).toBe("Two eggs");
    const part = attachmentPartUrl(notes, { size: 8, at: 0 });
    const sent = await fetch(`${person.origin}${part}`, { method: "POST", headers, body: "x" });
    expect(sent.status).toBe(403);
    expect(id).toBe(page);
  };
  const look = { page: pageAddressOf(page), look: true };
  await did(chat, "read", look);
  await did(chat, "try_out", { steps: [{ tool: "read", input: look }] });
  expect(windows).toBe(2);
  expect(await titlesIn(loom)).not.toContain("Pie");

  // Once the pictures are there, the key opens nothing.
  await expect(connectClient({ ...person, cookie: last })).rejects.toThrow("401");
});
