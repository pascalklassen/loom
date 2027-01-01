// A Date that Loom fills in, over the wire: with today by the server's clock, in the same act
// as what it follows, whoever makes that. The rules are in `@loom/databases` (today-when.ts).

import type { PropertyType, StoredValue, TodayWhen } from "@loom/contract";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { DatabaseWindow } from "../testing/database-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
const first = new Date(2026, 6, 15, 9);
const [today, later] = ["2026-07-15", "2026-07-20"];
beforeAll(async () => {
  server = await spawnServer([], { clock: first });
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "Money" })).id;
});
beforeEach(() => server.setClock(first));
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

/** Accounts with a balance, and a Date for when that was last looked up. */
async function accounts(todayWhen?: (ids: { balance: string }) => TodayWhen) {
  const { client } = loom;
  const place = { projectId, workspaceId: null };
  const { id: databaseId } = await client.page.create({
    ...place,
    parentId: null,
    title: "Accounts",
    database: true,
  });
  const add = async (name: string, type: PropertyType) =>
    (await client.database.addProperty({ databaseId, name, type })).property;
  const balance = await add("Balance", "number");
  const updated = await add("Updated", "date");
  const set = (to: TodayWhen | null, propertyId = updated.id) =>
    client.database.changeProperty({ databaseId, propertyId, todayWhen: to });
  await set(todayWhen?.({ balance: balance.id }) ?? { made: false, changed: [balance.id] });
  const window = await DatabaseWindow.open(loom, databaseId);
  const make = (more: Partial<Parameters<typeof client.page.create>[0]> = {}) =>
    client.page.create({ ...place, parentId: databaseId, title: "Savings", ...more });
  return {
    databaseId,
    window,
    ids: { balance: balance.id, updated: updated.id },
    add,
    set,
    make,
    when: () => window.setup!.properties.find(({ id }) => id === updated.id)!.todayWhen,
    fill: (page: string, values: Record<string, StoredValue | null>) =>
      client.database.setValues({ rows: [{ page, values }] }),
  };
}

test("a value brings today along in one act, and Undo takes back both", async () => {
  const { window, ids, make, fill } = await accounts();
  const { id: row } = await make();
  await fill(row, { [ids.balance]: 100 });
  await vi.waitFor(() =>
    expect(window.values(row)).toEqual({ [ids.balance]: 100, [ids.updated]: today }),
  );
  await server.setClock(new Date(2026, 6, 20, 9));
  const { changes } = await fill(row, { [ids.balance]: 120 });
  const now = { [ids.balance]: 120, [ids.updated]: later };
  await vi.waitFor(() => expect(window.values(row)).toEqual(now));
  expect(window.deltas.at(-1)!.rows).toEqual([{ page: row, values: now }]);
  await loom.client.database.takeBack({ changes });
  await vi.waitFor(() =>
    expect(window.values(row)).toEqual({ [ids.balance]: 100, [ids.updated]: today }),
  );
  // The same once more is no change, and a day given with it counts.
  await fill(row, { [ids.balance]: 100 });
  await fill(row, { [ids.balance]: 7, [ids.updated]: "2026-01-02" });
  await vi.waitFor(() =>
    expect(window.values(row)).toEqual({ [ids.balance]: 7, [ids.updated]: "2026-01-02" }),
  );
  await fill(row, { [ids.balance]: null });
  await vi.waitFor(() => expect(window.values(row) ?? {}).toEqual({}));
});

test("a new row has today, unless it, its Template or a file says otherwise", async () => {
  const { databaseId, window, ids, make } = await accounts(() => ({ made: true, changed: [] }));
  const held = async (row: string) =>
    (await DatabaseWindow.open(loom, databaseId)).values(row)[ids.updated];
  expect(await held((await make()).id)).toBe(today);
  const given = { [ids.updated]: "2026-01-02" };
  expect(await held((await make({ values: given })).id)).toBe("2026-01-02");
  const empty = await make({ values: { [ids.updated]: null, [ids.balance]: 1 } });
  expect(await held(empty.id)).toBeUndefined();
  // A Template is no row, and what it says goes before.
  const template = await make({ template: true, values: { [ids.balance]: 2 } });
  expect(await held(template.id)).toBeUndefined();
  expect(await held((await make({ from: template.id })).id)).toBe(today);
  await loom.client.database.setValues({ rows: [{ page: template.id, values: given }] });
  expect(await held((await make({ from: template.id })).id)).toBe("2026-01-02");
  // What a file leaves empty stays so.
  await loom.client.database.import({
    into: { databaseId },
    columns: [{ property: ids.balance }],
    rows: [{ title: "Old", values: [3] }],
  });
  await vi.waitFor(() => {
    const values = window.deltas.at(-1)!.rows!.map((each) => each.values);
    expect(values).toEqual([{ [ids.balance]: 3 }]);
  });
});

test("a quick note's row has today, but not where the person took the day out", async () => {
  const { databaseId, window, ids } = await accounts(() => ({ made: true, changed: [] }));
  const write = async (values: { property: string; name: string; words: string }[]) => {
    const answer = await loom.client.quickNote.write({
      id: crypto.randomUUID(),
      writtenAt: first.getTime(),
      text: "Savings",
      files: [],
      task: null,
      row: { databaseId, values },
    });
    if (answer.outcome !== "written") throw new Error(answer.asks);
    return answer.page!.id;
  };
  const row = await write([]);
  await vi.waitFor(() => expect(window.values(row)).toEqual({ [ids.updated]: today }));
  const without = await write([
    { property: ids.updated, name: "Updated", words: "" },
    { property: ids.balance, name: "Balance", words: "5" },
  ]);
  await vi.waitFor(() => expect(window.values(without)).toEqual({ [ids.balance]: 5 }));
});

test("only a Date goes by others, and not by itself, a Formula or what isn't there", async () => {
  const { ids, set, add } = await accounts();
  const changed = [ids.balance];
  await expect(set({ made: true, changed: [] }, ids.balance)).rejects.toThrow("only in a Date");
  await expect(set({ made: false, changed: [ids.updated] })).rejects.toThrow("can't go by itself");
  await expect(set({ made: false, changed: [crypto.randomUUID()] })).rejects.toThrow("no such");
  const button = await add("Press", "button");
  await expect(set({ made: false, changed: [button.id] })).rejects.toThrow("nobody fills in");
  await set({ made: true, changed: [...changed, ...changed] });
});

test("it is skipped while what it follows is in the Trash, and an old Version brings it back", async () => {
  const { databaseId, window, ids, set, when, make, fill, add } = await accounts();
  const { client } = loom;
  const { id: row } = await make();
  const rate = await add("Rate", "number");
  await set({ made: false, changed: [ids.balance, rate.id] });
  await client.database.removeProperty({ databaseId, propertyId: rate.id });
  await fill(row, { [ids.balance]: 1 });
  await vi.waitFor(() => expect(window.values(row)).toMatchObject({ [ids.updated]: today }));
  expect(when()).toEqual({ made: false, changed: [ids.balance, rate.id] });

  const old = (await client.page.versions({ pageId: databaseId }))[0]!;
  await server.setClock(new Date(2026, 6, 16, 9));
  await set(null);
  await vi.waitFor(() => expect(when()).toBeUndefined());
  const versions = await client.page.versions({ pageId: databaseId });
  expect(versions[0]!.did).toEqual(["Loom no longer puts today in Updated"]);
  await client.page.restore({ pageId: databaseId, versionId: old.id, emptying: {} });
  await vi.waitFor(() => expect(when()).toMatchObject({ made: false, changed: [ids.balance] }));
});

test("a Date that goes by one in the Trash can still get another type", async () => {
  const { databaseId, window, ids, set, make, fill, add } = await accounts();
  const { client } = loom;
  const rate = await add("Rate", "number");
  await set({ made: true, changed: [rate.id] });
  await client.database.removeProperty({ databaseId, propertyId: rate.id });
  const { id: row } = await make();
  await fill(row, { [ids.updated]: "2026-01-02" });
  const asked = { databaseId, propertyId: ids.updated, type: "number" } as const;
  expect((await client.database.changeType({ ...asked, emptying: 0 })).asks).toMatchObject({
    misfits: 1,
  });
  const { changes } = await client.database.changeType({ ...asked, emptying: 1 });
  const now = () => window.setup!.properties.find(({ id }) => id === ids.updated)!;
  await vi.waitFor(() => expect(now()).toMatchObject({ type: "number" }));
  await client.database.takeBack({ changes });
  await vi.waitFor(() =>
    expect(now()).toMatchObject({ type: "date", todayWhen: { made: true, changed: [rate.id] } }),
  );
});
