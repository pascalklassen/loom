// What a Status sets by itself as it becomes a value, over the wire. When a rule counts is
// tested by itself (`packages/databases/src/rules.test.ts`).

import type { PropertyType, Rule, StoredValue } from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { DatabaseWindow } from "../testing/database-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

const today = "2026-07-06";
let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
beforeAll(async () => {
  server = await spawnServer([], { clock: new Date(2026, 6, 6, 9) });
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "Garden" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

/** Jobs whose Status, once it is done, puts today in Finished and a name in Who. */
async function jobs() {
  const { client } = loom;
  const place = { projectId, workspaceId: null };
  const { id: databaseId } = await client.page.create({
    ...place,
    parentId: null,
    title: "Jobs",
    database: true,
  });
  const add = async (name: string, type: PropertyType) =>
    (await client.database.addProperty({ databaseId, name, type })).property;
  const state = await add("State", "status");
  const finished = await add("Finished", "date");
  const who = await add("Who", "text");
  const optionOf = (part: string) => state.options!.find((each) => each.part === part)!.id;
  const [open, done] = [optionOf("todo"), optionOf("done")];
  const rules: Rule[] = [
    {
      becomes: done,
      sets: [
        { property: finished.id, to: { today: true } },
        { property: who.id, to: "Kim" },
      ],
    },
  ];
  const set = (to: Rule[], propertyId = state.id) =>
    client.database.changeProperty({ databaseId, propertyId, rules: to });
  await set(rules);
  const window = await DatabaseWindow.open(loom, databaseId);
  return {
    databaseId,
    window,
    ids: { state: state.id, finished: finished.id, who: who.id },
    open,
    done,
    rules,
    set,
    make: (more: Partial<Parameters<typeof client.page.create>[0]> = {}) =>
      client.page.create({ ...place, parentId: databaseId, title: "Mow", ...more }),
    fill: (page: string, values: Record<string, StoredValue | null>) =>
      client.database.setValues({ rows: [{ page, values }] }),
    rulesNow: () => window.setup!.properties.find(({ id }) => id === state.id)!.rules,
  };
}

test("a value brings along what its rule sets, and Undo takes back all of it", async () => {
  const { window, ids, open, done, make, fill } = await jobs();
  const { id: row } = await make();
  const { changes } = await fill(row, { [ids.state]: done });
  const all = { [ids.state]: done, [ids.finished]: today, [ids.who]: "Kim" };
  await vi.waitFor(() => expect(window.values(row)).toEqual(all));
  await loom.client.database.takeBack({ changes });
  await vi.waitFor(() => expect(window.values(row)).toEqual({ [ids.state]: open }));
  // What is given with it counts before the rule.
  await fill(row, { [ids.state]: done, [ids.who]: "Robin" });
  await vi.waitFor(() => expect(window.values(row)).toEqual({ ...all, [ids.who]: "Robin" }));
});

test("a new row that begins done has it too, but not one out of a file", async () => {
  const { databaseId, window, ids, done, make } = await jobs();
  const { id: row } = await make({ values: { [ids.state]: done } });
  await vi.waitFor(() =>
    expect(window.values(row)).toEqual({
      [ids.state]: done,
      [ids.finished]: today,
      [ids.who]: "Kim",
    }),
  );
  await loom.client.database.import({
    into: { databaseId },
    columns: [{ property: ids.state }],
    rows: [{ title: "Old", values: ["Done"] }],
  });
  await vi.waitFor(() =>
    expect(window.deltas.at(-1)!.rows!.map((each) => each.values)).toEqual([{ [ids.state]: done }]),
  );
});

test("what can't be a rule is refused", async () => {
  const { ids, set, done, rules } = await jobs();
  await expect(set(rules, ids.who)).rejects.toThrow("Only a Status, a Choice or a Checkbox");
  await expect(set([{ becomes: crypto.randomUUID(), sets: [] }])).rejects.toThrow("no such value");
  await expect(set([...rules, ...rules])).rejects.toThrow("only one list");
  const own = [{ becomes: done, sets: [{ property: ids.state, to: done }] }];
  await expect(set(own)).rejects.toThrow("can't set itself");
});

test("the history says so, and an old Version and Undo bring rules back", async () => {
  const { databaseId, ids, set, rules, rulesNow } = await jobs();
  const { client } = loom;
  const old = (await client.page.versions({ pageId: databaseId }))[0]!;
  await server.setClock(new Date(2026, 6, 6, 21));
  const { changes } = await set([]);
  await vi.waitFor(() => expect(rulesNow()).toBeUndefined());
  const [newest] = await client.page.versions({ pageId: databaseId });
  expect(newest!.did).toEqual(["Changed what State sets by itself"]);
  await client.database.takeBack({ changes });
  await vi.waitFor(() => expect(rulesNow()).toEqual(rules));
  await set([]);
  await client.page.restore({ pageId: databaseId, versionId: old.id, emptying: {} });
  await vi.waitFor(() => expect(rulesNow()).toEqual(rules));
  // One in the Trash is skipped, and counts again once it is back.
  await client.database.removeProperty({ databaseId, propertyId: ids.who });
  await vi.waitFor(() => expect(rulesNow()).toEqual(rules));
});

test("Undo of another type brings back the rules, and leaves what they set", async () => {
  const { databaseId, window, ids, set, rules, rulesNow } = await jobs();
  const { client } = loom;
  const { property: place, changes: added } = await client.database.addProperty({
    databaseId,
    name: "Place",
    type: "text",
  });
  const more = rules.map((rule) => ({
    ...rule,
    sets: [...rule.sets, { property: place.id, to: "Shed" }],
  }));
  await set(more);
  const asked = { databaseId, propertyId: ids.state, type: "text", emptying: 0 } as const;
  const { changes: typed } = await client.database.changeType(asked);
  await vi.waitFor(() => expect(rulesNow()).toBeUndefined());
  const { left } = await client.database.takeBack({ changes: [...added, ...typed] });
  expect(left).toEqual([{ page: databaseId, left: [{ what: "property", property: "Place" }] }]);
  await vi.waitFor(() => expect(rulesNow()).toEqual(more));
  expect(window.setup!.properties.map(({ name }) => name)).toContain("Place");
});

test("Undo takes away what only its own rules set, also where it takes back another type", async () => {
  const { databaseId, window, ids, set, rules, rulesNow } = await jobs();
  const { client } = loom;
  const { property: place, changes: added } = await client.database.addProperty({
    databaseId,
    name: "Place",
    type: "text",
  });
  const sets = [{ property: place.id, to: "Shed" }];
  const { changes: ruled } = await set([{ ...rules[0]!, sets }]);
  const asked = { databaseId, propertyId: ids.state, type: "text", emptying: 0 } as const;
  const { changes: typed } = await client.database.changeType(asked);
  const { left } = await client.database.takeBack({ changes: [...added, ...ruled, ...typed] });
  expect(left).toEqual([]);
  await vi.waitFor(() => expect(rulesNow()).toEqual(rules));
  expect(window.setup!.properties.map(({ name }) => name)).not.toContain("Place");
});
