// What Claude fills in by itself, over the wire (docs/adr/0024): when it reads a row, what
// stays, and what happens when it can't. The fake agent puts in the word after "say" in what
// is asked for (agents/fake/scenarios.ts).

import type { FillsNow, Page, PropertyType, StoredValue } from "@loom/contract";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { DatabaseWindow } from "../testing/database-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000 });
/** Claude answers beside everything else that goes on. */
const until = (check: () => void) => vi.waitFor(check, { timeout: 15_000 });
let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
let now = new Date(2026, 6, 6, 9).getTime();
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"], { clock: new Date(now) });
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "Garden" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});
/** Lets so many seconds go by. */
const wait = async (seconds: number) => {
  now += seconds * 1000;
  await server.setClock(new Date(now));
};
beforeEach(() => wait(3600));

async function receipts(ask = "say Baumarkt") {
  const { client } = loom;
  const place = { projectId, workspaceId: null };
  const { id: databaseId } = await client.page.create({
    ...place,
    parentId: null,
    title: "Receipts",
    database: true,
  });
  const add = async (name: string, type: PropertyType) =>
    (await client.database.addProperty({ databaseId, name, type })).property.id;
  const shop = await add("Shop", "text");
  const note = await add("Note", "text");
  const asks = (to: string | null, propertyId = shop) =>
    client.database.changeProperty({
      databaseId,
      propertyId,
      fill: to === null ? null : { ask: to },
    });
  await asks(ask);
  const window = await DatabaseWindow.open(loom, databaseId);
  let fills!: FillsNow;
  const events = await client.database.fills({ databaseId });
  void (async () => {
    for await (const event of events) fills = event.data;
  })().catch(() => {});
  return {
    databaseId,
    window,
    shop,
    note,
    add,
    asks,
    now: () => fills,
    make: (title: string, values: Record<string, StoredValue> = {}) =>
      client.page.create({ ...place, parentId: databaseId, title, values }),
    give: (page: string, values: Record<string, StoredValue | null>) =>
      client.database.setValues({ rows: [{ page, values }] }),
    fillRows: () => client.database.fillRows({ databaseId, propertyId: shop }),
  };
}

test("a new row is filled in once it is left alone, and its history says by whom", async () => {
  const { window, make, asks, databaseId } = await receipts();
  const row = await make("Paint");
  await wait(10);
  expect(window.holds(row)).toEqual({});
  await loom.client.page.update({
    pageId: row.id,
    client: crypto.randomUUID(),
    title: "Paint for the shed",
  });
  await wait(15);
  expect(window.holds(row)).toEqual({});
  await wait(10);
  await until(() => expect(window.holds(row)).toEqual({ Shop: "Baumarkt" }));
  const [newest] = await loom.client.page.versions({ pageId: row.id });
  expect(newest).toMatchObject({
    by: { kind: "loom" },
    reason: { type: "did", what: "Filled in by Claude" },
  });
  await wait(12 * 3600);
  await asks("");
  const [setUp] = await loom.client.page.versions({ pageId: databaseId });
  expect(setUp!.did).toEqual(["Claude fills in Shop"]);
});

test("Claude's own value follows the row, and what someone gave stays", async () => {
  const { window, make, give, asks, shop, note } = await receipts();
  const [his, theirs] = [await make("Paint"), await make("Nails", { [shop]: "Hardware store" })];
  await wait(25);
  await until(() => expect(window.holds(his)).toEqual({ Shop: "Baumarkt" }));
  // Another wish alone asks nothing; the row does, once it says something else.
  await asks("say Market");
  await wait(300);
  expect(window.holds(his)).toEqual({ Shop: "Baumarkt" });
  await give(his.id, { [note]: "Two tins" });
  await give(theirs.id, { [note]: "A box" });
  await wait(60);
  expect(window.holds(his)["Shop"]).toBe("Baumarkt");
  await wait(65);
  await until(() => expect(window.holds(his)["Shop"]).toBe("Market"));
  expect(window.holds(theirs)).toEqual({ Shop: "Hardware store", Note: "A box" });

  // Emptied by someone it stays empty, until they ask for all empty rows.
  await give(his.id, { [shop]: null });
  await give(his.id, { [note]: "Three tins" });
  await wait(130);
  await wait(10);
  expect(window.holds(his)).toEqual({ Note: "Three tins" });
});

test("one press fills in the rows there are, and only those that need it", async () => {
  const { window, make, fillRows, asks, shop, now: fills } = await receipts();
  await asks(null);
  const rows: Page[] = [];
  for (const nth of [1, 2, 3, 4, 5]) rows.push(await make(`Bill ${nth}`));
  const theirs = await make("Mine", { [shop]: "Own" });
  const empty = await make("");
  await expect(fillRows()).rejects.toThrow("no such Property");
  await asks("say Baumarkt");
  await wait(300);
  expect(window.holds(rows[0]!)).toEqual({});
  expect(await fillRows()).toEqual({ rows: 6 });
  await until(() =>
    expect(rows.map((row) => window.holds(row))).toEqual(rows.map(() => ({ Shop: "Baumarkt" }))),
  );
  expect(window.holds(theirs)).toEqual({ Shop: "Own" });
  expect(window.holds(empty)).toEqual({});
  await until(() => expect(fills()).toEqual({ rows: [], waiting: 0, failed: null }));
});

test("many rows at once and a locked row aren't filled in by themselves", async () => {
  const { window, databaseId, make, asks, shop, note } = await receipts();
  const { client } = loom;
  await client.database.import({
    into: { databaseId },
    columns: [{ property: note }],
    rows: Array.from({ length: 21 }, (_, nth) => ({ title: `Old ${nth}`, values: [""] })),
  });
  const locked = await make("Locked");
  await client.page.setLocked({ pageId: locked.id, locked: true });
  await wait(25);
  await wait(10);
  expect(window.deltas.some(({ rows }) => rows?.some(({ values }) => values[shop]))).toBe(false);
  await expect(asks("x", await addStatus(databaseId))).rejects.toThrow("Claude can fill in a Text");
});
const addStatus = async (databaseId: string) =>
  (await loom.client.database.addProperty({ databaseId, type: "status" })).property.id;

test("a row Claude couldn't fill in says why, and is tried again when asked", async () => {
  const { window, databaseId, make, fillRows, now: fills } = await receipts();
  const row = await make("A failing one");
  await wait(25);
  const failed = { rows: 1, why: "The fake model is unavailable." };
  await until(() => expect(fills()).toEqual({ rows: [], waiting: 0, failed }));
  // Nobody asks again by the clock.
  await wait(600);
  expect(fills().failed).toEqual(failed);
  await loom.client.page.update({
    pageId: row.id,
    client: crypto.randomUUID(),
    title: "A hanging one",
  });
  await fillRows();
  await until(() => expect(fills()).toEqual({ rows: [row.id], waiting: 1, failed: null }));
  // What is changed meanwhile is read anew.
  await loom.client.database.stopFilling({ databaseId });
  await until(() => expect(fills()).toEqual({ rows: [], waiting: 0, failed: null }));
  await loom.client.page.update({
    pageId: row.id,
    client: crypto.randomUUID(),
    title: "A good one",
  });
  await wait(25);
  await until(() => expect(window.holds(row)).toEqual({ Shop: "Baumarkt" }));
});

test("a rule that follows from Claude's value starts no round of its own", async () => {
  const { window, databaseId, make, asks, shop, note, add } = await receipts();
  await asks(null);
  const { client } = loom;
  const kind = await add("Kind", "choice");
  const { option } = await client.database.addOption({
    databaseId,
    propertyId: kind,
    name: "House",
  });
  await client.database.changeProperty({
    databaseId,
    propertyId: kind,
    rules: [{ becomes: option.id, sets: [{ property: note, to: "Tax" }] }],
  });
  await asks("say House", kind);
  const row = await make("Paint");
  await wait(25);
  await until(() => expect(window.holds(row)).toEqual({ Kind: option.id, Note: "Tax" }));
  const { length } = await client.page.versions({ pageId: row.id });
  await wait(300);
  await wait(10);
  expect(await client.page.versions({ pageId: row.id })).toHaveLength(length);
  expect(shop in window.values(row.id)).toBe(false);
});

test("Undo gives back what Claude was asked before its Property had other types", async () => {
  const { databaseId, window, shop, asks } = await receipts("the shop");
  const { client } = loom;
  const becomes = async (type: PropertyType) =>
    (await client.database.changeType({ databaseId, propertyId: shop, type, emptying: 0 })).changes;
  const changes = [
    ...(await becomes("checkbox")),
    ...(await becomes("number")),
    ...(await asks("the price")).changes,
  ];
  const its = () => window.setup!.properties.find(({ id }) => id === shop);
  await until(() => expect(its()).toMatchObject({ type: "number", fill: { ask: "the price" } }));
  const { left } = await client.database.takeBack({ changes });
  expect(left).toEqual([]);
  await until(() => expect(its()).toMatchObject({ type: "text", fill: { ask: "the shop" } }));
});

test("rows that wait move along with a day Claude fills in, and their history says why", async () => {
  const { databaseId, window, add, asks, make } = await receipts("");
  const { client } = loom;
  await asks(null);
  const on = await add("On", "date");
  const { property: by } = await client.database.addProperty({
    databaseId,
    name: "Waits for",
    type: "pages",
    linksTo: databaseId,
  });
  const moves = { from: on, until: null };
  await client.database.setWaits({ databaseId, waits: { by: by.id, moves } });
  await asks("say 2026-12-20", on);
  const paint = await make("Paint");
  const shed = await make("Shed", { [on]: "2026-12-16", [by.id]: [paint.id] });
  await wait(25);
  await until(() => expect(window.holds(paint)).toEqual({ On: "2026-12-20" }));
  await until(() => expect(window.values(shed.id)[on]).toBe("2026-12-21"));
  const [newest] = await client.page.versions({ pageId: shed.id });
  expect(newest).toMatchObject({
    by: { kind: "loom" },
    reason: { type: "did", what: "Moved along with a row it waits for" },
  });
});
