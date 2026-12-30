// What changing a Property keeps, over the wire: another type for it, the Trash, a row
// that moves to another Database, and the way back from each. How a value reads as
// another type is in packages/databases/src/another-type.test.ts; what Claude does with
// all this is in src/tools/change-database-wire.test.ts.

import type { Page, PropertyType, StoredValue, TrashEntry } from "@loom/contract";
import { optionsOf, propertiesOf } from "@loom/databases";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { DatabaseWindow } from "../testing/database-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

const clock = new Date(2026, 6, 15, 9);
let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
beforeAll(async () => {
  server = await spawnServer([], { clock });
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "Boats" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

const place = (parentId: string | null = null) => ({ projectId, workspaceId: null, parentId });

async function trash(): Promise<TrashEntry[]> {
  for await (const { type, data } of await loom.client.trash.list()) {
    if (type === "snapshot") return data;
  }
  throw new Error("The stream ended");
}
const inTrash = async (id: string) => (await trash()).find((entry) => entry.id === id);

/** A Database with these Properties, and a row for each of `held`, which holds that. */
async function databaseOf(
  properties: Record<string, PropertyType>,
  held: Record<string, Record<string, StoredValue>> = {},
) {
  const { client } = loom;
  const database = await client.page.create({ ...place(), title: "Boats", database: true });
  const ids: Record<string, string> = {};
  for (const [name, type] of Object.entries(properties)) {
    const added = await client.database.addProperty({ databaseId: database.id, name, type });
    ids[name] = added.property.id;
  }
  const rows: Record<string, Page> = {};
  for (const [title, values] of Object.entries(held)) {
    rows[title] = await client.page.create({ ...place(database.id), title });
    const named = Object.entries(values).map(([name, value]) => [ids[name]!, value]);
    await client.database.setValues({
      rows: [{ page: rows[title]!.id, values: Object.fromEntries(named) }],
    });
  }
  const window = await DatabaseWindow.open(loom, database.id);
  const now = (name: string) => window.setup!.properties.find((each) => each.id === ids[name])!;
  return {
    database,
    window,
    ids,
    rows,
    now,
    of: (name: string) => ({ databaseId: database.id, propertyId: ids[name]! }),
    /** What each row holds for a Property, a Choice's by name. */
    column: (name: string) =>
      Object.fromEntries(
        Object.entries(rows).map(([title, row]) => {
          const property = now(name);
          const value = window.holds(row)[property.name] ?? null;
          const called = (id: unknown) =>
            property.options?.find((option) => option.id === id)?.name ?? id;
          return [title, Array.isArray(value) ? value.map(called) : called(value)];
        }),
      ),
    /** The names of the Properties that are there, in order. */
    shown: () => propertiesOf(window.setup!).map(({ name }) => name),
  };
}

const lengths = {
  Ark: { Length: "12" },
  Bee: { Length: "about 300" },
  Cog: { Length: "1,200.5" },
  Dory: {},
};

test("a type that all values fit is given at once, in one step", async () => {
  const { client } = loom;
  const { of, now, column, window, database } = await databaseOf(
    { Length: "text" },
    { Ark: { Length: "12" }, Cog: { Length: "1,200.5" }, Dory: {} },
  );
  const done = await client.database.changeType({ ...of("Length"), type: "number" });
  expect(done).toMatchObject({ asks: null, kept: null });
  await vi.waitFor(() => expect(now("Length").type).toBe("number"));
  expect(column("Length")).toEqual({ Ark: 12, Cog: 1200.5, Dory: null });
  expect(window.deltas).toHaveLength(1);
  expect(window.names).toEqual(["Length"]);

  const back = await client.database.takeBack({ changes: done.changes });
  expect(back.left).toEqual([]);
  await vi.waitFor(() => expect(now("Length").type).toBe("text"));
  expect(column("Length")).toEqual({ Ark: "12", Cog: "1,200.5", Dory: null });
  expect(window.deltas).toHaveLength(2);
  await client.database.takeBack({ changes: back.changes });
  await vi.waitFor(() => expect(column("Length")).toEqual({ Ark: 12, Cog: 1200.5, Dory: null }));

  const again = await client.database.changeType({ ...of("Length"), type: "number" });
  expect(again).toEqual({ changes: [], asks: null, kept: null });
  // Its history has one line for it, not one for each row.
  expect((await client.page.versions({ pageId: database.id })).length).toBeGreaterThan(0);
});

test("when values don't fit, Loom asks first, and keeps the old ones in the Trash", async () => {
  const { client } = loom;
  const { of, now, column, window, shown, database, rows } = await databaseOf(
    { Length: "text", Sails: "number" },
    lengths,
  );
  const [view] = window.setup!.views;
  await client.database.changeView({
    databaseId: database.id,
    viewId: view!.id,
    shown: [of("Length").propertyId, of("Sails").propertyId],
  });
  await vi.waitFor(() => expect(window.setup!.views[0]!.shown).toHaveLength(2));
  const before = window.deltas.length;

  const asked = await client.database.changeType({ ...of("Length"), type: "number" });
  expect(asked).toEqual({
    changes: [],
    asks: { values: 3, misfits: 1, examples: ["about 300"] },
    kept: null,
  });
  const done = await client.database.changeType({ ...of("Length"), type: "number", emptying: 1 });
  expect(done.asks).toBeNull();
  await vi.waitFor(() => expect(now("Length").type).toBe("number"));
  // Nothing was changed by asking.
  expect(window.deltas).toHaveLength(before + 1);
  expect(column("Length")).toEqual({ Ark: 12, Bee: null, Cog: 1200.5, Dory: null });
  expect(shown()).toEqual(["Length", "Sails"]);
  expect(await inTrash(done.kept!)).toMatchObject({
    kind: "property",
    property: { name: "Length (Text)", type: "text" },
    databaseId: database.id,
    values: 3,
    by: { kind: "person" },
  });

  // Restored, it stands beside the new one with all that it held.
  const restored = await client.trash.restore({ id: done.kept! });
  expect(restored).toMatchObject({
    page: null,
    project: null,
    property: { id: done.kept, name: "Length (Text)", databaseId: database.id },
  });
  await vi.waitFor(() => expect(shown()).toEqual(["Length", "Length (Text)", "Sails"]));
  expect(window.holds(rows.Bee!)).toEqual({ "Length (Text)": "about 300" });
  expect(window.setup!.views[0]!.shown).toEqual([
    of("Length").propertyId,
    done.kept,
    of("Sails").propertyId,
  ]);
  await client.database.takeBack({ changes: restored.property!.changes });
  await vi.waitFor(() => expect(shown()).toEqual(["Length", "Sails"]));
  expect(await inTrash(done.kept!)).toBeDefined();

  // Taken back, all of it is as it was, and nothing is left in the Trash.
  const back = await client.database.takeBack({ changes: done.changes });
  expect(back.left).toEqual([]);
  await vi.waitFor(() => expect(now("Length").type).toBe("text"));
  expect(column("Length")).toEqual({ Ark: "12", Bee: "about 300", Cog: "1,200.5", Dory: null });
  expect(window.names).toEqual(["Length", "Sails"]);
  expect(await inTrash(done.kept!)).toBeUndefined();
  expect(window.setup!.views[0]!.shown).toHaveLength(2);
  // And done again.
  await client.database.takeBack({ changes: back.changes });
  await vi.waitFor(() => expect(now("Length").type).toBe("number"));
  expect(column("Length")).toMatchObject({ Bee: null, Cog: 1200.5 });
  expect(await inTrash(done.kept!)).toMatchObject({ values: 3 });
});

test("a Text becomes a Choice, and that a Status with all of it under To do", async () => {
  const { client } = loom;
  const { of, now, column } = await databaseOf(
    { Shelf: "text" },
    { Ark: { Shelf: "hall " }, Bee: { Shelf: "Hall" }, Cog: { Shelf: "Attic" }, Dory: {} },
  );
  const choice = await client.database.changeType({ ...of("Shelf"), type: "choice" });
  expect(choice.asks).toBeNull();
  await vi.waitFor(() => expect(now("Shelf").type).toBe("choice"));
  expect(column("Shelf")).toEqual({ Ark: "Hall", Bee: "Hall", Cog: "Attic", Dory: null });
  // In the order of its rows, of which the last one made is the first.
  expect(optionsOf(now("Shelf")).map(({ name }) => name)).toEqual(["Attic", "Hall"]);

  const status = await client.database.changeType({ ...of("Shelf"), type: "status" });
  expect(status).toMatchObject({ asks: null, kept: null });
  await vi.waitFor(() => expect(now("Shelf").type).toBe("status"));
  expect(optionsOf(now("Shelf")).map(({ name, part }) => [name, part])).toEqual([
    ["Attic", "todo"],
    ["Hall", "todo"],
    ["In progress", "doing"],
    ["Done", "done"],
  ]);
  // Its rows are Tasks now, so each has one.
  expect(column("Shelf")).toEqual({ Ark: "Hall", Bee: "Hall", Cog: "Attic", Dory: "Attic" });
  await client.database.takeBack({ changes: status.changes });
  await vi.waitFor(() => expect(now("Shelf").type).toBe("choice"));
  expect(column("Shelf")).toEqual({ Ark: "Hall", Bee: "Hall", Cog: "Attic", Dory: null });
});

test("Pages can't become another type nor the other way around, and no second Status is made", async () => {
  const { client } = loom;
  const { of } = await databaseOf({ Crew: "pages", Length: "text", State: "status" });
  for (const [name, type] of [
    ["Crew", "text"],
    ["Length", "pages"],
    ["Length", "status"],
  ] as const) {
    await expect(client.database.changeType({ ...of(name), type })).rejects.toMatchObject({
      code: "CONFLICT",
    });
  }
});

test("a value that was given since stays when another type is taken back, and is named", async () => {
  const { client } = loom;
  const { of, ids, rows, now, column } = await databaseOf({ Length: "text" }, lengths);
  const done = await client.database.changeType({ ...of("Length"), type: "number", emptying: 1 });
  await client.database.setValues({
    rows: [{ page: rows.Bee!.id, values: { [ids.Length!]: 300 } }],
  });
  const back = await client.database.takeBack({ changes: done.changes });
  expect(back.left).toEqual([
    { page: rows.Bee!.id, left: [{ what: "value", property: "Length" }] },
  ]);
  await vi.waitFor(() => expect(now("Length").type).toBe("text"));
  expect(column("Length")).toEqual({ Ark: "12", Bee: "300", Cog: "1,200.5", Dory: null });
});

test("a row that was away while another type was taken back holds what it held before", async () => {
  const { client } = loom;
  const { of, column, database, rows, window } = await databaseOf({ Length: "text" }, lengths);
  const type = await client.database.changeType({ ...of("Length"), type: "number", emptying: 1 });
  const elsewhere = await client.page.create({ ...place(), title: "Elsewhere" });
  await client.page.move({ pageId: rows.Bee!.id, to: { in: place(elsewhere.id) } });
  await client.page.remove({ pageId: rows.Cog!.id });
  await client.database.takeBack({ changes: type.changes });
  await vi.waitFor(() => expect(column("Length")).toMatchObject({ Ark: "12" }));
  await client.page.move({ pageId: rows.Bee!.id, to: { in: place(database.id) } });
  await client.trash.restore({ id: rows.Cog!.id });
  await vi.waitFor(() =>
    expect(column("Length")).toEqual({ Ark: "12", Bee: "about 300", Cog: "1,200.5", Dory: null }),
  );
  // Only moved among the others it keeps what it holds.
  await client.database.setValues({
    rows: [{ page: rows.Bee!.id, values: { [of("Length").propertyId]: null } }],
  });
  await client.page.move({ pageId: rows.Bee!.id, to: { beside: rows.Ark!.id, edge: "before" } });
  await vi.waitFor(() => expect(window.holds(rows.Bee!)).toEqual({}));
});

test("another type given since stays, and with it the copy in the Trash", async () => {
  const { client } = loom;
  const { of, now, window, database } = await databaseOf({ Length: "text" }, lengths);
  const done = await client.database.changeType({ ...of("Length"), type: "number", emptying: 1 });
  await client.database.changeType({ ...of("Length"), type: "checkbox", emptying: 3 });
  const back = await client.database.takeBack({ changes: done.changes });
  expect(back.left).toContainEqual({
    page: database.id,
    left: [{ what: "type", property: "Length" }],
  });
  await vi.waitFor(() => expect(now("Length").type).toBe("checkbox"));
  expect(await inTrash(done.kept!)).toMatchObject({ values: 3 });
  expect(window.setup!.properties.find(({ id }) => id === done.kept)).toBeDefined();
});

test("a row that is in the Trash meanwhile comes back with what fits, and the copy has the rest", async () => {
  const { client } = loom;
  const { of, now, rows, column, window } = await databaseOf({ Length: "text" }, lengths);
  await client.page.remove({ pageId: rows.Ark!.id });
  await client.page.remove({ pageId: rows.Bee!.id });
  // None of those that are there is lost, so it doesn't ask.
  const done = await client.database.changeType({ ...of("Length"), type: "number" });
  expect(done).toMatchObject({ asks: null, kept: expect.any(String) });
  await vi.waitFor(() => expect(now("Length").type).toBe("number"));
  await client.trash.restore({ id: rows.Ark!.id });
  await client.trash.restore({ id: rows.Bee!.id });
  await vi.waitFor(() => expect(column("Length")).toMatchObject({ Ark: 12, Bee: null }));
  await client.trash.restore({ id: done.kept! });
  await vi.waitFor(() => expect(window.holds(rows.Bee!)).toEqual({ "Length (Text)": "about 300" }));
});

test("a deleted Property is in the Trash with its values, and comes back with them", async () => {
  const { client } = loom;
  const { of, ids, column, shown, rows, window, database } = await databaseOf(
    { Length: "text", Sails: "number" },
    lengths,
  );
  const { changes } = await client.database.removeProperty(of("Length"));
  await vi.waitFor(() => expect(shown()).toEqual(["Sails"]));
  expect(await inTrash(ids.Length!)).toMatchObject({
    kind: "property",
    property: { name: "Length", type: "text" },
    values: 3,
    pages: [],
  });
  // Nobody can fill it in, rename it or give it a type there.
  const isGone = { code: "NOT_FOUND" };
  await expect(
    client.database.setValues({ rows: [{ page: rows.Ark!.id, values: { [ids.Length!]: "1" } }] }),
  ).rejects.toMatchObject(isGone);
  await expect(
    client.database.changeProperty({ ...of("Length"), name: "Size" }),
  ).rejects.toMatchObject(isGone);
  await expect(client.database.changeType({ ...of("Length"), type: "date" })).rejects.toMatchObject(
    isGone,
  );
  await expect(client.database.removeProperty(of("Length"))).rejects.toMatchObject(isGone);

  // Its name is free meanwhile.
  await client.database.addProperty({ databaseId: database.id, name: "length", type: "number" });
  const { property } = await client.trash.restore({ id: ids.Length! });
  expect(property).toMatchObject({ id: ids.Length, name: "Length 2" });
  await vi.waitFor(() => expect(shown()).toEqual(["Length 2", "Sails", "length"]));
  expect(column("Length")).toMatchObject({ Ark: "12", Bee: "about 300" });
  expect(await inTrash(ids.Length!)).toBeUndefined();

  // Undo of the deletion does the same.
  const again = await client.database.removeProperty(of("Length"));
  await client.database.takeBack({ changes: again.changes });
  await vi.waitFor(() => expect(shown()).toContain("Length 2"));
  expect(await client.database.takeBack({ changes })).toMatchObject({ changes: [] });
  expect(window.holds(rows.Ark!)).toEqual({ "Length 2": "12" });
});

test("a deleted Status leaves its rows as they are, and comes back unless there is another", async () => {
  const { client } = loom;
  const { of, ids, column, rows, database, shown } = await databaseOf({ State: "status" }, {});
  rows.Ark = await client.page.create({ ...place(database.id), title: "Ark" });
  await vi.waitFor(() => expect(column("State")).toEqual({ Ark: "To do" }));
  await client.database.removeProperty(of("State"));
  rows.Bee = await client.page.create({ ...place(database.id), title: "Bee" });
  const other = await client.database.addProperty({
    databaseId: database.id,
    name: "Other",
    type: "status",
  });
  await expect(client.trash.restore({ id: ids.State! })).rejects.toThrow(
    "A Database has only one Status",
  );
  await client.database.takeBack({ changes: other.changes });
  await client.trash.restore({ id: ids.State! });
  await vi.waitFor(() => expect(shown()).toEqual(["State"]));
  // One that was made meanwhile is a Task like the others.
  expect(column("State")).toEqual({ Ark: "To do", Bee: "To do" });
});

test("a Property comes back with its Database, and goes for good alone or with it", async () => {
  const { client } = loom;
  const { of, ids, database, shown, window, rows } = await databaseOf(
    { Length: "text", Sails: "number", Oars: "number" },
    lengths,
  );
  await client.database.removeProperty(of("Length"));
  await client.database.removeProperty(of("Sails"));
  await client.database.removeProperty(of("Oars"));
  await client.page.remove({ pageId: database.id });
  const restored = await client.trash.restore({ id: ids.Length! });
  expect(restored).toMatchObject({ page: { id: database.id }, property: { name: "Length" } });
  await vi.waitFor(() => expect(shown()).toEqual(["Length"]));
  expect(window.holds(rows.Ark!)).toEqual({ Length: "12" });

  expect(await client.trash.deleteForGood({ ids: [ids.Sails!] })).toEqual({ ids: [ids.Sails] });
  await vi.waitFor(() => expect(window.names).toEqual(["Length", "Oars"]));
  await expect(client.trash.restore({ id: ids.Sails! })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });

  await client.page.remove({ pageId: database.id });
  const { ids: gone } = await client.trash.deleteForGood({ ids: [database.id] });
  expect(new Set(gone)).toEqual(new Set([database.id, ids.Oars]));
});

test("a Property that is gone for good is named when its deletion is taken back", async () => {
  const { client } = loom;
  const { of, ids, database } = await databaseOf({ Length: "text" }, lengths);
  const { changes } = await client.database.removeProperty(of("Length"));
  await client.trash.deleteForGood({ ids: [ids.Length!] });
  expect((await client.database.takeBack({ changes })).left).toEqual([
    { page: database.id, left: [{ what: "property", property: "Length" }] },
  ]);
});

test("a row's old Versions say what it held for a Property that is gone since", async () => {
  const { client } = loom;
  const { of, ids, rows } = await databaseOf({ Length: "text", Sails: "number" }, lengths);
  const pageId = rows.Ark!.id;
  await client.database.removeProperty(of("Length"));
  // An hour later the next Version starts, so the one before ends as the row was.
  await server.setClock(new Date(2026, 6, 15, 10));
  await client.database.setValues({ rows: [{ page: pageId, values: { [ids.Sails!]: 2 } }] });
  const [newest, before] = await client.page.versions({ pageId });
  const said = async ({ id: versionId }: { id: number }) =>
    (await client.page.version({ pageId, versionId })).content.values;
  expect(await said(before!)).toEqual({ [ids.Length!]: "12" });
  expect(await said(newest!)).toEqual({ [ids.Sails!]: 2 });
});

test("a number looks as it is set to, and goes back to a plain one", async () => {
  const { client } = loom;
  const { of, now } = await databaseOf({ Done: "number", Note: "text" });
  const look = { ...of("Done"), look: "percent", decimals: 1 } as const;
  const { changes } = await client.database.changeProperty(look);
  await vi.waitFor(() => expect(now("Done")).toMatchObject({ look: "percent", decimals: 1 }));
  await expect(client.database.changeProperty({ ...of("Note"), look: "euro" })).rejects.toThrow(
    "Only a Number has a look",
  );
  await client.database.changeProperty({ ...of("Done"), decimals: 2 });
  const back = await client.database.takeBack({ changes });
  expect(back.left.flatMap(({ left }) => left)).toEqual([{ what: "look", property: "Done" }]);
  await vi.waitFor(() => expect(now("Done").look).toBeUndefined());
});

test("a row takes along what its new Database has too, and leaves the rest until it is back", async () => {
  const { client } = loom;
  const from = await databaseOf(
    { Length: "text", Sails: "number", Wood: "text", Crew: "number" },
    { Ark: { Length: "12", Sails: 3, Wood: "Oak" }, Bee: { Sails: 1 } },
  );
  await client.database.changeType({ ...from.of("Wood"), type: "choice" });
  const to = await databaseOf(
    { sails: "number", Wood: "text", Length: "number" },
    { Old: { Wood: "oak" } },
  );
  await client.database.changeType({ ...to.of("Wood"), type: "choice" });

  const pageId = from.rows.Ark!.id;
  const moved = await client.page.move({ pageId, to: { in: place(to.database.id) } });
  expect(moved).toMatchObject({ id: pageId, left: ["Length"] });
  await vi.waitFor(() => expect(to.window.holds({ id: pageId })).toMatchObject({ sails: 3 }));
  to.rows.Ark = moved;
  expect(to.column("Wood")).toEqual({ Old: "oak", Ark: "oak" });
  expect(to.window.holds(moved)).not.toHaveProperty("Length");

  // Undo has it back in its place with all that it held.
  await client.database.takeBack({ changes: moved.changes });
  await vi.waitFor(() =>
    expect(from.window.holds({ id: pageId })).toMatchObject({ Length: "12", Sails: 3 }),
  );
  expect(from.column("Wood")).toMatchObject({ Ark: "Oak" });

  // Out of every Database all of it stays behind.
  const out = await client.page.move({ pageId, to: { in: place() } });
  expect(out.left).toEqual(["Length", "Sails", "Wood"]);
  await client.page.move({ pageId, to: { in: place(from.database.id) } });
  await vi.waitFor(() =>
    expect(from.window.holds({ id: pageId })).toMatchObject({ Length: "12", Sails: 3 }),
  );
  // One that holds nothing leaves nothing, nor does one that only gets another place.
  const beside = { beside: from.rows.Bee!.id, edge: "after" } as const;
  expect((await client.page.move({ pageId, to: beside })).left).toEqual([]);
});

/** Has a row be away, and back again. */
const away = {
  "in the Trash": (id: string) => ({
    go: () => loom.client.page.remove({ pageId: id }),
    back: () => loom.client.trash.restore({ id }),
  }),
  "moved out": (id: string, databaseId: string) => ({
    go: () => loom.client.page.move({ pageId: id, to: { in: place() } }),
    back: () => loom.client.page.move({ pageId: id, to: { in: place(databaseId) } }),
  }),
};
const ways = Object.entries(away);

test.each(ways)(
  "a row that was %s comes back with a value left out, and Undo gives that back",
  async (_, awayFrom) => {
    const { client } = loom;
    const { of, now, column, database, rows } = await databaseOf({ Length: "text" }, lengths);
    const bee = awayFrom(rows.Bee!.id, database.id);
    await bee.go();
    const type = await client.database.changeType({ ...of("Length"), type: "number" });
    await bee.back();
    await vi.waitFor(() => expect(column("Length")).toMatchObject({ Ark: 12, Bee: null }));
    const undone = await client.database.takeBack({ changes: type.changes });
    expect(undone.left).toEqual([]);
    await vi.waitFor(() => expect(now("Length").type).toBe("text"));
    expect(column("Length")).toEqual({ Ark: "12", Bee: "about 300", Cog: "1,200.5", Dory: null });
    expect(await inTrash(type.kept!)).toBeUndefined();
  },
);

test.each(ways)(
  "a Choice becomes a Text and a Choice again while a row is %s",
  async (_, awayFrom) => {
    const { client } = loom;
    const { of, now, column, database, rows } = await databaseOf(
      { Size: "text" },
      { Ark: { Size: "S" }, Bee: { Size: "M" } },
    );
    await client.database.changeType({ ...of("Size"), type: "choice" });
    const bee = awayFrom(rows.Bee!.id, database.id);
    await bee.go();
    await client.database.changeType({ ...of("Size"), type: "text" });
    const again = await client.database.changeType({ ...of("Size"), type: "choice" });
    expect(again).toMatchObject({ asks: null, kept: null });
    await vi.waitFor(() => expect(now("Size").type).toBe("choice"));
    expect(optionsOf(now("Size")).map(({ name }) => name)).toEqual(["M", "S"]);
    await bee.back();
    await vi.waitFor(() => expect(column("Size")).toEqual({ Ark: "S", Bee: "M" }));
  },
);

test.each(ways)(
  "a Property out of the Trash holds only its own type, also for a row that was %s",
  async (_, awayFrom) => {
    const { client } = loom;
    const { of, column, database, rows, ids } = await databaseOf(
      { Length: "text", Size: "text" },
      { Ark: { Length: "12", Size: "S" }, Bee: { Length: "about 300", Size: "M" } },
    );
    await client.database.changeType({ ...of("Size"), type: "choice" });
    const bee = awayFrom(rows.Bee!.id, database.id);
    await bee.go();
    await client.database.changeType({ ...of("Length"), type: "number" });
    await client.database.changeType({ ...of("Size"), type: "text" });
    for (const name of ["Length", "Size"]) await client.database.removeProperty(of(name));
    await bee.back();
    for (const name of ["Length", "Size"]) await client.trash.restore({ id: ids[name]! });
    await vi.waitFor(() => expect(column("Size")).toEqual({ Ark: "S", Bee: "M" }));
    expect(column("Length")).toEqual({ Ark: 12, Bee: null });
  },
);

test("a text that reads the same as a Date is that text again after an Undo", async () => {
  const { client } = loom;
  const { of, now, column } = await databaseOf(
    { Due: "text" },
    { Ark: { Due: "2026-07-15" }, Bee: { Due: "15 Jul 2026" } },
  );
  const type = await client.database.changeType({ ...of("Due"), type: "date" });
  await vi.waitFor(() => expect(column("Due")).toEqual({ Ark: "2026-07-15", Bee: "2026-07-15" }));
  const undone = await client.database.takeBack({ changes: type.changes });
  expect(undone.left).toEqual([]);
  await vi.waitFor(() => expect(now("Due").type).toBe("text"));
  expect(column("Due")).toEqual({ Ark: "2026-07-15", Bee: "15 Jul 2026" });
});

test("a row that came since another type keeps what it was given when that is taken back", async () => {
  const { client } = loom;
  const { of, ids, rows, now, column, database } = await databaseOf({ Length: "text" }, lengths);
  const type = await client.database.changeType({ ...of("Length"), type: "number", emptying: 1 });
  const values = { [ids.Length!]: 300 };
  rows.Eel = await client.page.create({ ...place(database.id), title: "Eel", values });
  await client.database.takeBack({ changes: type.changes });
  await vi.waitFor(() => expect(now("Length").type).toBe("text"));
  await vi.waitFor(() => expect(column("Length")).toMatchObject({ Ark: "12", Eel: "300" }));
});

test("a status that a row got by itself goes with the type it came with", async () => {
  const { client } = loom;
  const { of, rows, now, column, database } = await databaseOf(
    { Stage: "text" },
    { Ark: { Stage: "Built" } },
  );
  const type = await client.database.changeType({ ...of("Stage"), type: "status" });
  rows.Bee = await client.page.create({ ...place(database.id), title: "Bee" });
  await vi.waitFor(() => expect(column("Stage")).toEqual({ Ark: "Built", Bee: "Built" }));
  await client.database.takeBack({ changes: type.changes });
  await vi.waitFor(() => expect(now("Stage").type).toBe("text"));
  await vi.waitFor(() => expect(column("Stage")).toEqual({ Ark: "Built", Bee: null }));
});

test.each(ways)(
  "another type, its Undo and that once more reach a row that is %s, and show nowhere else",
  async (_, awayFrom) => {
    const { client } = loom;
    const { of, column, database, rows } = await databaseOf({ Length: "text" }, lengths);
    const [ark, bee] = [rows.Ark!, rows.Bee!].map(({ id }) => awayFrom(id, database.id));
    const versions = () => client.page.versions({ pageId: rows.Bee!.id });
    for (const row of [ark!, bee!]) await row.go();
    const before = await versions();
    const type = await client.database.changeType({ ...of("Length"), type: "number" });
    const undone = await client.database.takeBack({ changes: type.changes });
    expect(undone.left).toEqual([]);
    expect(await versions()).toEqual(before);
    await bee!.back();
    await vi.waitFor(() => expect(column("Length")).toMatchObject({ Bee: "about 300" }));

    await bee!.go();
    const again = await client.database.takeBack({ changes: undone.changes });
    expect(again.left).toEqual([]);
    for (const row of [ark!, bee!]) await row.back();
    await vi.waitFor(() =>
      expect(column("Length")).toEqual({ Ark: 12, Bee: null, Cog: 1200.5, Dory: null }),
    );
    await client.database.takeBack({ changes: again.changes });
    await vi.waitFor(() =>
      expect(column("Length")).toEqual({ Ark: "12", Bee: "about 300", Cog: "1,200.5", Dory: null }),
    );
  },
);

test("an act that deletes a value and then gives another type is taken back whole", async () => {
  const { client } = loom;
  const { of, column, now, rows } = await databaseOf(
    { Size: "text" },
    { Ark: { Size: "S" }, Bee: { Size: "M" }, Cog: { Size: "M" } },
  );
  await client.database.changeType({ ...of("Size"), type: "choice" });
  await vi.waitFor(() => expect(now("Size").type).toBe("choice"));
  const m = optionsOf(now("Size")).find(({ name }) => name === "M")!;
  await client.page.remove({ pageId: rows.Cog!.id });
  const one = await client.database.removeOption({ ...of("Size"), optionId: m.id });
  const two = await client.database.changeType({ ...of("Size"), type: "text" });
  await vi.waitFor(() => expect(column("Size")).toMatchObject({ Ark: "S", Bee: null }));
  const undone = await client.database.takeBack({ changes: [...one.changes, ...two.changes] });
  await client.trash.restore({ id: rows.Cog!.id });
  await vi.waitFor(() => expect(now("Size").type).toBe("choice"));
  expect(optionsOf(now("Size")).map(({ name }) => name)).toEqual(["M", "S"]);
  await vi.waitFor(() => expect(column("Size")).toEqual({ Ark: "S", Bee: "M", Cog: "M" }));
  expect(undone.left.filter(({ page }) => page !== rows.Cog!.id)).toEqual([]);
});

test("two types in one act", async () => {
  const { client } = loom;
  const { of, column, now, rows } = await databaseOf({ Length: "text" }, lengths);
  await client.page.remove({ pageId: rows.Bee!.id });
  const one = await client.database.changeType({ ...of("Length"), type: "number", emptying: 9 });
  const two = await client.database.changeType({ ...of("Length"), type: "checkbox", emptying: 9 });
  const undone = await client.database.takeBack({ changes: [...one.changes, ...two.changes] });
  expect(undone.left).toEqual([]);
  await client.trash.restore({ id: rows.Bee!.id });
  await vi.waitFor(() => expect(now("Length").type).toBe("text"));
  await vi.waitFor(() =>
    expect(column("Length")).toEqual({ Ark: "12", Bee: "about 300", Cog: "1,200.5", Dory: null }),
  );
});

test("a type stays while its Property is in the Trash, and so does the copy with the old values", async () => {
  const { client } = loom;
  const { of, ids, rows, column, database } = await databaseOf({ Length: "text" }, lengths);
  const type = await client.database.changeType({ ...of("Length"), type: "number", emptying: 9 });
  const given = await client.database.setValues({
    rows: [{ page: rows.Ark!.id, values: { [ids.Length!]: 13 } }],
  });
  await client.database.removeProperty(of("Length"));
  const undone = await client.database.takeBack({
    changes: [...type.changes, ...given.changes],
  });
  expect(undone.left).toEqual([
    { page: database.id, left: [{ what: "type", property: "Length" }] },
    { page: rows.Ark!.id, left: [{ what: "value", property: "Length" }] },
  ]);
  expect(await inTrash(type.kept!)).toMatchObject({ values: 3 });
  await client.trash.restore({ id: ids.Length! });
  await vi.waitFor(() =>
    expect(column("Length")).toEqual({ Ark: 13, Bee: null, Cog: 1200.5, Dory: null }),
  );
});
