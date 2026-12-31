// Custom blocks over the wire: Pages that Claude makes with code, which Loom then runs
// (docs/adr/0016-a-custom-block-runs-in-a-locked-frame.md).

import { dirname } from "node:path";
import { rmSync } from "node:fs";
import type { Page } from "@loom/contract";
import { blockCode, readPage } from "@loom/pages";
import { afterAll, beforeAll, expect, test } from "vitest";
import { AgentChat } from "../testing/fake-agent.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let chat: AgentChat;
let folder: string;
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"]);
  loom = await connectClient(server);
  const path = await makeRepo("garden");
  folder = dirname(path);
  const { id } = await loom.client.project.add({ path, name: "Garden" });
  chat = await AgentChat.start(loom, id);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  rmSync(folder, { recursive: true, force: true });
});

const pageOf = async (id: string): Promise<Page> => {
  for await (const event of await loom.client.page.list()) {
    if (event.type === "snapshot") return event.data.find((page) => page.id === id)!;
  }
  throw new Error("The stream ended");
};
const code = "<p>Beds</p>\n<script>\n  const beds = [1, 2];\n</script>";
const text = `Shows the beds.\n\n\`\`\`html\n${code}\n\`\`\``;
const create = async (page: object) => chat.calls("create", { pages: [page] });

/** What the Page says to whoever opens it now. */
async function codeOf(pageId: string): Promise<string | null> {
  for await (const event of await loom.client.page.subscribe({ pageId })) {
    if (event.type === "snapshot") return blockCode(readPage(event.data.doc));
  }
  throw new Error("The stream ended");
}

test("Claude makes a Custom block, and changes its code like any text", async () => {
  const made = await create({ title: "Beds", block: true, text });
  expect(made).toMatchObject({ isError: false });
  const { id } = made.pages![0]!;
  expect(await pageOf(id)).toMatchObject({ block: true, database: false });
  expect(await codeOf(id)).toBe(code);

  await chat.calls("edit", {
    edits: [{ page: `/pages/${id}`, passages: [{ old: "[1, 2]", new: "[1, 2, 3]" }] }],
  });
  expect(await codeOf(id)).toBe(code.replace("[1, 2]", "[1, 2, 3]"));
  expect((await chat.calls("read", { page: `/pages/${id}` })).text).toContain(
    "It is a Custom block",
  );
  expect((await chat.calls("find", {})).text).toContain("a Custom block");
});

test("a Page made from a Template that is a Custom block is one too", async () => {
  const { id } = (await create({ title: "Beds", block: true, text })).pages![0]!;
  const template = await loom.client.page.saveAsTemplate({ pageId: id });
  expect(template.block).toBe(true);
  const made = await create({ title: "Paths", from: `/pages/${template.id}` });
  expect(await pageOf(made.pages![0]!.id)).toMatchObject({ block: true });

  const { projectId } = template;
  const empty = await loom.client.page.create({ projectId, workspaceId: null, parentId: null });
  await loom.client.page.startFrom({ pageId: empty.id, template: template.id });
  expect(await pageOf(empty.id)).toMatchObject({ block: true });
});

test("a Custom block without code is refused, and so is one that is a Database as well", async () => {
  for (const [more, why] of [
    [{ text: "Only words" }, "needs its code"],
    [{ text: "```js\nlet a;\n```" }, "needs its code"],
    [{ database: { properties: [] } }, "takes no `database`"],
  ] as const) {
    const refused = await create({ title: "Beds", block: true, ...more });
    expect(refused).toMatchObject({ isError: true });
    expect(refused.text).toContain(why);
  }
});

test("without a window to draw it in Claude is told that nobody has seen it, a Page as well as a Custom block", async () => {
  const { id } = (await create({ title: "Beds", block: true, text })).pages![0]!;
  const unseen = await chat.calls("read", { page: `/pages/${id}`, look: true });
  expect(unseen).toMatchObject({ isError: true });
  expect(unseen.text).toContain("Tell the person that you haven't seen it");
  const plain = (await create({ title: "Notes" })).pages![0]!;
  const unlooked = await chat.calls("read", { page: `/pages/${plain.id}`, look: true });
  expect(unlooked).toMatchObject({ isError: true });
  expect(unlooked.text).toContain("Tell the person that you haven't seen how it looks");
  // So it isn't sent to look either.
  const edits = [{ page: `/pages/${plain.id}`, style: { color: "#3d7ea6" } }];
  expect((await chat.calls("edit", { edits })).text).not.toContain("look at it");
});

const inText = (address: string) => `Boil it.\n\n\`\`\`custom-block\nblock: ${address}\n\`\`\``;
test("Claude puts a Custom block into a text, but nothing that is none or that it doesn't see", async () => {
  const { id } = (await create({ title: "Timer", block: true, text })).pages![0]!;
  const recipe = await create({ title: "Jam", text: inText(`/pages/${id}`) });
  expect(recipe).toMatchObject({ isError: false });
  const jam = `/pages/${recipe.pages![0]!.id}`;
  expect((await chat.calls("read", { page: jam })).text).toContain(inText(`/pages/${id}`));

  expect((await create({ title: "Tea", text: inText(jam) })).text).toContain("is no Custom block");
  const elsewhere = await loom.client.project.add({ name: "Kitchen" });
  const hidden = await AgentChat.start(loom, elsewhere.id);
  const made = await hidden.calls("create", { pages: [{ title: "Clock", block: true, text }] });
  const asked = await create({ title: "Tea", text: inText(`/pages/${made.pages![0]!.id}`) });
  expect(asked).toMatchObject({ isError: true });
  expect(asked.text).toContain("sees no Page");
  expect((await create({ title: "Tea", text: inText("nowhere") })).isError).toBe(true);
});
