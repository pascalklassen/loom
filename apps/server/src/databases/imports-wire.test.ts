// Rows out of a CSV file over the wire: one act makes them with all they need, and one Undo
// takes all of it back. Which rows they are is worked out before (`imports.test.ts` of
// `@loom/databases`); the way for Claude is in src/tools/imports-wire.test.ts.

import type { CsvImport, CsvPicks, LiveEvent, PropertyType } from "@loom/contract";
import { optionsOf } from "@loom/databases";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { DatabaseWindow } from "../testing/database-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
beforeAll(async () => {
  server = await spawnServer();
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "Garden" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

const header = ["Plant", "Bed", "Height", "Planted", "Seen as"];
const picks: CsvPicks = { numbers: "comma", misfits: "empty" };

/** A Database of plants with a Choice and a Number. */
async function plants() {
  const { client } = loom;
  const { id: databaseId } = await client.page.create({
    projectId,
    workspaceId: null,
    parentId: null,
    title: "Plants",
    database: true,
  });
  const add = async (name: string, type: PropertyType) =>
    (await client.database.addProperty({ databaseId, name, type })).property;
  const bed = await add("Bed", "choice");
  const height = await add("Height", "number");
  const { option: south } = await client.database.addOption({
    databaseId,
    propertyId: bed.id,
    name: "South",
  });
  const window = await DatabaseWindow.open(loom, databaseId);
  const file: CsvImport = {
    columns: [
      { property: bed.id },
      { property: height.id },
      { new: { name: "Planted", type: "date" } },
      { new: { name: "Seen as", type: "tags" } },
    ],
    rows: [
      { title: "Fern", values: ["south", 0.4, "2026-03-01", ["Shade", "Green"]] },
      { title: "Oak", values: ["North", 12, null, null] },
      { title: "", values: [null, null, null, ["green"]] },
    ],
  };
  const setup = () => window.setup!;
  const named = (name: string) => setup().properties.find((each) => each.name === name);
  const inIt = (name: string) => optionsOf(named(name)!).map((each) => each.name);
  return { databaseId, bed, height, south, window, file, setup, named, inIt };
}

/** All a live list holds now. */
async function listed<T>(list: Promise<AsyncIterable<LiveEvent<T[], unknown>>>): Promise<T[]> {
  for await (const event of await list) if (event.type === "snapshot") return event.data;
  throw new Error("It didn't open");
}
const inTrash = () => listed(loom.client.trash.list());
const rowsOf = async (databaseId: string) =>
  (await listed(loom.client.page.list()))
    .filter(({ parentId }) => parentId === databaseId)
    .toSorted((a, b) => a.position - b.position);

test("lines become rows in the file's order, with the Properties and values they need", async () => {
  const { databaseId, bed, height, south, window, file, setup, named, inIt } = await plants();
  await loom.client.page.create({
    projectId,
    workspaceId: null,
    parentId: databaseId,
    title: "Moss",
  });
  await loom.client.database.import({ into: { databaseId }, ...file });
  await vi.waitFor(async () =>
    expect((await rowsOf(databaseId)).map(({ title }) => title)).toEqual([
      "Fern",
      "Oak",
      "",
      "Moss",
    ]),
  );
  const [fern, oak, nameless] = await rowsOf(databaseId);
  await vi.waitFor(() => expect(named("Seen as")).toBeDefined());
  const [planted, seen] = [named("Planted")!, named("Seen as")!];
  expect(planted.type).toBe("date");
  expect(inIt("Seen as")).toEqual(["Shade", "Green"]);
  expect(inIt("Bed")).toEqual(["South", "North"]);
  await vi.waitFor(() =>
    expect(window.values(fern!.id)).toEqual({
      [bed.id]: south.id,
      [height.id]: 0.4,
      [planted.id]: "2026-03-01",
      [seen.id]: seen.options!.map(({ id }) => id),
    }),
  );
  expect(window.values(oak!.id)).toEqual({
    [bed.id]: named("Bed")!.options![1]!.id,
    [height.id]: 12,
  });
  expect(window.values(nameless!.id)).toEqual({ [seen.id]: [seen.options![1]!.id] });
  // New Properties show where the person looks: in the only View there is.
  const [view] = setup().views;
  expect(view!.shown).toEqual(expect.arrayContaining([planted.id, seen.id]));
});

test("one Undo takes all of it back, and it can be done again and taken back again", async () => {
  const { databaseId, window, file, named, inIt } = await plants();
  const { client } = loom;
  const many = {
    ...file,
    rows: Array.from({ length: 30 }, (_, at) => ({
      ...file.rows[at % 3]!,
      title: `Plant ${at}`,
    })),
  };
  let act: { changes: number[]; trashed: string[] } = {
    ...(await client.database.import({ into: { databaseId }, ...many })),
    trashed: [],
  };
  for (const round of ["once", "twice"]) {
    const back = await client.database.takeBack({ changes: act.changes, withPages: true });
    expect({ round, left: back.left }).toEqual({ round, left: [] });
    expect(back.trashed).toHaveLength(1);
    await vi.waitFor(async () => {
      expect(await rowsOf(databaseId)).toEqual([]);
      expect(named("Planted")).toBeUndefined();
      expect(inIt("Bed")).toEqual(["South"]);
    });
    // One entry for all of them.
    const entry = (await inTrash()).find(({ id }) => id === back.trashed[0]);
    expect(entry).toMatchObject({ kind: "rows", databaseId, rows: 30 });

    act = await client.database.takeBack({ changes: back.changes, restore: back.trashed });
    await vi.waitFor(async () => {
      expect((await rowsOf(databaseId)).map(({ title }) => title)).toEqual(
        many.rows.map(({ title }) => title),
      );
      expect(named("Planted")).toBeDefined();
      expect(inIt("Bed")).toEqual(["South", "North"]);
    });
    const [first] = await rowsOf(databaseId);
    await vi.waitFor(() => expect(Object.keys(window.values(first!.id)!)).toHaveLength(4));
  }
});

test("a row that was changed since stays, with the Properties, and is named", async () => {
  const { databaseId, height, file, named } = await plants();
  const { client } = loom;
  const { changes } = await client.database.import({ into: { databaseId }, ...file });
  const [fern] = await rowsOf(databaseId);
  await client.database.setValues({ rows: [{ page: fern!.id, values: { [height.id]: 0.5 } }] });
  const back = await client.database.takeBack({ changes, withPages: true });
  expect(back.left).toEqual([{ page: fern!.id, left: [{ what: "page" }] }]);
  await vi.waitFor(async () =>
    expect((await rowsOf(databaseId)).map(({ title }) => title)).toEqual(["Fern"]),
  );
  expect(named("Planted")).toBeDefined();
});

test("a file can become a Database of its own, which Undo takes away as one", async () => {
  const { file } = await plants();
  const { client } = loom;
  const { databaseId, changes } = await client.database.import({
    into: { projectId, workspaceId: null, parentId: null, title: "From a file" },
    columns: [{ new: { name: "Bed", type: "choice" } }],
    rows: file.rows.map(({ title, values }) => ({ title, values: values.slice(0, 1) })),
  });
  expect(await rowsOf(databaseId)).toHaveLength(3);
  const back = await client.database.takeBack({ changes, withPages: true });
  expect(back.trashed).toEqual([databaseId]);
  await client.database.takeBack({ changes: back.changes, restore: back.trashed });
  expect(await rowsOf(databaseId)).toHaveLength(3);
});

test("what was picked is there for the next file with this header, and for no other", async () => {
  const { databaseId, bed, height, file, named } = await plants();
  const { client } = loom;
  const columns: CsvPicks["columns"] = ["title", ...file.columns];
  expect(await client.database.importPicks({ databaseId, header })).toBeNull();
  await client.database.import({
    into: { databaseId },
    ...file,
    picked: { header, picks: { ...picks, columns } },
  });
  await vi.waitFor(() => expect(named("Seen as")).toBeDefined());
  // A Property that was made is what the column goes to from then on.
  expect(await client.database.importPicks({ databaseId, header })).toEqual({
    ...picks,
    columns: [
      "title",
      { property: bed.id },
      { property: height.id },
      { property: named("Planted")!.id },
      { property: named("Seen as")!.id },
    ],
  });
  expect(await client.database.importPicks({ databaseId, header: ["Plant"] })).toBeNull();
});

test("all or nothing comes in", async () => {
  const { databaseId, bed, file, named } = await plants();
  const { client } = loom;
  const into = { databaseId };
  const wrong: [string, CsvImport][] = [
    [
      "This doesn't fit a Property of the type Number.",
      { ...file, rows: [...file.rows, { title: "Ash", values: ["South", "tall", null, null] }] },
    ],
    [
      "Two columns can't go to the same Property.",
      { ...file, columns: [{ property: bed.id }, { property: bed.id }, ...file.columns.slice(2)] },
    ],
    [
      "There's no such Property in this Database anymore.",
      { ...file, columns: [{ property: crypto.randomUUID() }, ...file.columns.slice(1)] },
    ],
  ];
  for (const [why, each] of wrong) {
    await expect(client.database.import({ into, ...each })).rejects.toThrow(why);
  }
  expect(await rowsOf(databaseId)).toEqual([]);
  expect(named("Planted")).toBeUndefined();
});

test("rows an Undo took away come back from the Trash together, and go with their Database", async () => {
  const { databaseId, file } = await plants();
  const { client } = loom;
  const rows = Array.from({ length: 25 }, () => file.rows[0]!);
  const { changes } = await client.database.import({ into: { databaseId }, ...file, rows });
  const taken = await client.database.takeBack({ changes, withPages: true });
  const entry = taken.trashed[0]!;
  await client.page.remove({ pageId: databaseId });
  const restored = await client.trash.restore({ id: entry });
  expect(restored).toMatchObject({ page: { id: databaseId }, rows: { databaseId, count: 25 } });
  expect(await rowsOf(databaseId)).toHaveLength(25);

  const again = await client.database.import({ into: { databaseId }, ...file, rows });
  const gone = await client.database.takeBack({ changes: again.changes, withPages: true });
  await client.page.remove({ pageId: databaseId });
  await client.trash.deleteForGood({ ids: [databaseId] });
  const trash = await inTrash();
  expect(trash.map(({ id }) => id)).not.toContain(gone.trashed[0]);
  expect(trash.map(({ id }) => id)).not.toContain(databaseId);
});

test("as many rows as a file may have come in, go and come back in a moment", async () => {
  const { databaseId, file } = await plants();
  const { client } = loom;
  const rows = Array.from({ length: 5000 }, (_, at) => ({
    ...file.rows[at % 3]!,
    title: `Plant ${at}`,
  }));
  const times: number[] = [];
  const timed = async <T>(call: Promise<T>): Promise<T> => {
    const from = performance.now();
    const answer = await call;
    times.push(performance.now() - from);
    return answer;
  };
  const { changes } = await timed(client.database.import({ into: { databaseId }, ...file, rows }));
  const back = await timed(client.database.takeBack({ changes, withPages: true }));
  await timed(client.database.takeBack({ changes: back.changes, restore: back.trashed }));
  expect(await rowsOf(databaseId)).toHaveLength(5000);
  // Generous, for a busy machine: what it guards against takes minutes.
  expect(Math.max(...times)).toBeLessThan(20_000);
}, 60_000);
