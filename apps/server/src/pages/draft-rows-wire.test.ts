// A row that opens as it is made is a draft over the wire: closed as it was, it goes for good
// and leaves nothing behind; once something is written in it, or leads to it, it stays.

import type { Page } from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";
import { line } from "../testing/written-page.ts";

let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
beforeAll(async () => {
  server = await spawnServer();
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "Boats" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

const window = { client: "a-window" };

/** A Database with a Text, and the way to make rows in it. */
async function jobs() {
  const { client } = loom;
  const place = { projectId, workspaceId: null };
  const { id: databaseId } = await client.page.create({
    ...place,
    parentId: null,
    title: "Jobs",
    database: true,
  });
  const { property } = await client.database.addProperty({ databaseId, name: "Who", type: "text" });
  const make = (more: Partial<Parameters<typeof client.page.create>[0]> = {}) =>
    client.page.create({ ...place, parentId: databaseId, draft: true, ...more });
  const discard = async ({ id }: Pick<Page, "id">) =>
    (await client.page.discard({ pageId: id })).discarded;
  return { client, databaseId, who: property.id, make, discard };
}

test("a draft closed as it was is gone for good, and isn't in the Trash", async () => {
  const { client, who, make, discard } = await jobs();
  const row = await make({ values: { [who]: "Ann" } });
  expect(await discard(row)).toBe(true);
  const gone = { code: "NOT_FOUND" };
  await expect(client.page.versions({ pageId: row.id })).rejects.toMatchObject(gone);
  await expect(client.trash.restore({ id: row.id })).rejects.toMatchObject(gone);
  // Asked again, as by a second window, there is nothing left to do.
  expect(await discard(row)).toBe(false);
});

test("what was typed and taken away again counts as nothing", async () => {
  const { client, who, make, discard } = await jobs();
  const row = await make();
  await client.page.update({ pageId: row.id, ...window, title: "Mend" });
  await client.page.update({ pageId: row.id, ...window, title: "" });
  await client.database.setValues({ rows: [{ page: row.id, values: { [who]: "Ann" } }] });
  await client.database.setValues({ rows: [{ page: row.id, values: { [who]: null } }] });
  expect(await discard(row)).toBe(true);
});

test("a title, a value, an icon or a word in its text keeps it", async () => {
  const { client, who, make, discard } = await jobs();
  const titled = await make();
  await client.page.update({ pageId: titled.id, ...window, title: "Mend the sail" });
  const held = await make();
  await client.database.setValues({ rows: [{ page: held.id, values: { [who]: "Ann" } }] });
  const signed = await make();
  await client.page.setIcon({ pageId: signed.id, icon: "⛵" });
  const written = await make();
  const steps = [{ stepType: "replace", from: 0, to: 0, slice: { content: [line("Oak planks")] } }];
  await client.page.write({ pageId: written.id, ...window, version: 0, steps });
  for (const row of [titled, held, signed, written]) expect(await discard(row)).toBe(false);
});

test("one that something leads to stays, and so does one that is no draft", async () => {
  const { client, databaseId, make, discard } = await jobs();
  const { property } = await client.database.addProperty({
    databaseId,
    name: "After",
    type: "pages",
    linksTo: databaseId,
  });
  const linked = await make();
  await make({ title: "Launch", values: { [property.id]: [linked.id] } });
  expect(await discard(linked)).toBe(false);
  expect(await discard(await make({ draft: undefined }))).toBe(false);
});

test("what its Template holds is no change, and what is inside goes along", async () => {
  const { client, make, discard } = await jobs();
  const template = await make({ title: "Repair", template: true, draft: undefined });
  const inside = { projectId, workspaceId: null, parentId: template.id };
  await client.page.create({ ...inside, title: "Parts" });
  const row = await make({ from: template.id });
  expect(await discard(row)).toBe(true);
  // One that was put inside it since is the person's.
  const kept = await make({ from: template.id });
  await client.page.create({ ...inside, parentId: kept.id });
  expect(await discard(kept)).toBe(false);
});

test("every window sees it go", async () => {
  const { client, make, discard } = await jobs();
  const row = await make();
  const told = await client.page.list();
  const next = async () => (await told.next()).value;
  expect(JSON.stringify(await next())).toContain(row.id);
  await discard(row);
  await vi.waitFor(async () =>
    expect(await next()).toMatchObject({ type: "delta", data: { type: "remove", id: row.id } }),
  );
});
