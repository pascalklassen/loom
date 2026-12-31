// Formulas that follow links between Databases, over the wire: the server keeps a line that
// reads another Database, refuses one that would read itself on any way round, and puts
// the lines of others right when what they read changes.

import { workedOut } from "@loom/databases";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { DatabaseWindow } from "../testing/database-window.ts";
import { DatabaseList, databaseOf, rowIn } from "../testing/linked-databases.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";
import { momentAt } from "../today.ts";

let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
let list: DatabaseList;
beforeAll(async () => {
  server = await spawnServer([]);
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "Yard" })).id;
  list = await DatabaseList.open(loom);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

const works = (home: { id: string }, name: string) =>
  list.formula(home.id, name).formula !== undefined;

/** Specs, and the Tasks that link to them; `formula` adds one to either, by today's names. */
async function specsAndTasks() {
  const { client } = loom;
  const specs = await databaseOf(loom, projectId, "Specs", [{ name: "Budget", type: "number" }]);
  const tasks = await databaseOf(loom, projectId, "Tasks", [
    { name: "Spec", type: "pages", linksTo: specs.id, single: true },
    { name: "Hours", type: "number" },
    { name: "Stage", type: "choice" },
  ]);
  const stage = { databaseId: tasks.id, propertyId: tasks.ids["Stage"]! };
  await client.database.addOption({ ...stage, name: "Built" });
  await vi.waitFor(() => expect(list.property(tasks.id, "Stage").options).toHaveLength(1));
  const formula = async (
    home: { id: string; ids: Record<string, string> },
    name: string,
    line: string,
  ) => {
    const read = list.read(home.id, line);
    if (!read.formula) throw new Error(read.problem.message);
    const { property } = await client.database.addProperty({
      databaseId: home.id,
      name,
      type: "formula",
      formula: read.formula.stored,
    });
    home.ids[name] = property.id;
    await vi.waitFor(() => expect(list.property(home.id, name)).toBeDefined());
    return property;
  };
  return { specs, tasks, formula };
}

test("A Formula reads the rows that link here, and what they give follows in a window", async () => {
  const { specs, tasks, formula } = await specsAndTasks();
  const built = list.property(tasks.id, "Stage").options![0]!.id;
  const spec = await rowIn(loom, projectId, specs, "Boat", { Budget: 9 });
  await rowIn(loom, projectId, tasks, "Hull", { Spec: [spec.id], Hours: 3, Stage: built });
  const mast = await rowIn(loom, projectId, tasks, "Mast", { Spec: [spec.id], Hours: 4 });
  const { id: hours } = await formula(specs, "Hours", "SUM([Tasks].[Hours])");
  const { id: share } = await formula(
    specs,
    "Share",
    'COUNTIF([Tasks].[Stage],"Built")/COUNTA([Tasks])',
  );
  const { id: left } = await formula(tasks, "Left", "[Spec].[Budget]-[Hours]");

  const windows = new Map([
    [specs.id, await DatabaseWindow.open(loom, specs.id)],
    [tasks.id, await DatabaseWindow.open(loom, tasks.id)],
  ]);
  const listed = await (await loom.client.page.list()).next();
  if (listed.done || listed.value.type !== "snapshot") throw new Error("No Pages");
  const pages = listed.value.data;
  const look = (home: string) =>
    workedOut({
      id: home,
      name: "",
      setup: windows.get(home)!.setup!,
      others: list.all.filter(({ id }) => id !== home),
      valuesOf: (row, of) => windows.get(of)!.values(row),
      pages: () => pages,
      momentAt,
      today: "2026-12-29",
    });
  expect(look(specs.id).valuesOf(spec.id)).toMatchObject({ [hours]: 7, [share]: 0.5 });
  expect(look(tasks.id).valuesOf(mast.id)).toMatchObject({ [left]: 5 });
  await loom.client.database.setValues({
    rows: [{ page: mast.id, values: { [tasks.ids["Hours"]!]: 10 } }],
  });
  await vi.waitFor(() => expect(look(specs.id).valuesOf(spec.id)[hours]).toBe(13));
});

test("A Formula that would read itself through another Database is refused, by names", async () => {
  const { specs, tasks, formula } = await specsAndTasks();
  await formula(specs, "Spent", "SUM([Tasks].[Hours])");
  await formula(tasks, "Part", "[Hours]/[Spec].[Spent]");
  const line = `SUM({linked:${tasks.ids["Spec"]}}.{property:${tasks.ids["Part"]}})`;
  await expect(
    loom.client.database.changeProperty({
      databaseId: specs.id,
      propertyId: specs.ids["Spent"]!,
      formula: line,
    }),
  ).rejects.toThrow("Spent would read itself: it reads Part, which reads Spent.");
  // So is one that goes round by way of itself: a total of its own rows' totals.
  const waits = await databaseOf(loom, projectId, "Steps", []);
  const { client } = loom;
  const { property } = await client.database.addProperty({
    databaseId: waits.id,
    name: "After",
    type: "pages",
  });
  await client.database.changeProperty({
    databaseId: waits.id,
    propertyId: property.id,
    linksTo: waits.id,
  });
  const added = await client.database.addProperty({
    databaseId: waits.id,
    name: "All",
    type: "formula",
    formula: "1",
  });
  await expect(
    client.database.changeProperty({
      databaseId: waits.id,
      propertyId: added.property.id,
      formula: `SUM({linked:${property.id}}.{property:${added.property.id}})`,
    }),
  ).rejects.toThrow("All would read itself.");
});

test("Reading a Property through a link needs the limit; counting and titles don't", async () => {
  const { specs, formula } = await specsAndTasks();
  const { client } = loom;
  const { property } = await client.database.addProperty({
    databaseId: specs.id,
    name: "About",
    type: "pages",
  });
  await vi.waitFor(() => expect(list.property(specs.id, "About")).toBeDefined());
  expect(list.read(specs.id, "SUM([About].[Hours])").problem?.message).toBe(
    "About can hold any Page. Limit it to one Database to read a Property through it.",
  );
  await formula(specs, "How many", "COUNTA([About])");
  await formula(specs, "Which", 'TEXTJOIN(", ",TRUE,[About].[Title])');
  expect(property.linksTo).toBeUndefined();
});

test("Another type in one Database puts the lines of another right, and one Undo takes both back", async () => {
  const { specs, tasks, formula } = await specsAndTasks();
  const { client } = loom;
  await formula(tasks, "Is built", '[Stage]="Built"');
  await formula(specs, "Built", 'COUNTIF([Tasks].[Stage],"Built")');
  await formula(specs, "All built", "AND([Tasks].[Is built])");
  const kept = () => ["Built", "All built"].map((name) => list.property(specs.id, name).formula);
  const before = kept();
  const { changes } = await client.database.changeType({
    databaseId: tasks.id,
    propertyId: tasks.ids["Stage"]!,
    type: "text",
  });
  await vi.waitFor(() => expect(list.property(tasks.id, "Stage").type).toBe("text"));
  await vi.waitFor(() => expect(kept()[0]).toContain('"Built"'));
  expect(kept()[1]).toBe(before[1]);
  for (const name of ["Built", "All built"]) {
    expect(list.formula(specs.id, name).problem).toBeUndefined();
  }
  const { left } = await client.database.takeBack({ changes });
  expect(left).toEqual([]);
  await vi.waitFor(() => expect(kept()).toEqual(before));
  expect(list.formula(specs.id, "Built").formula?.line).toBe('COUNTIF([Tasks].[Stage],"Built")');
});

test("What a Formula reads elsewhere gets back the type it worked with, with what its rows held", async () => {
  const { specs, tasks, formula } = await specsAndTasks();
  const { client } = loom;
  const boat = await rowIn(loom, projectId, specs, "Boat", { Budget: 9 });
  const values = { Spec: [boat.id], Hours: 4.5 };
  const mast = await rowIn(loom, projectId, tasks, "Mast", values);
  await formula(specs, "Spent", "SUM([Tasks].[Hours])");
  await formula(specs, "Left", "[Budget]-[Spent]");
  await formula(tasks, "Tight", "[Spec].[Left]<1");
  const before = (home: { id: string; ids: Record<string, string> }, name: string) =>
    client.database.typeBefore({ databaseId: home.id, propertyId: home.ids[name]! });
  const hours = { databaseId: tasks.id, propertyId: tasks.ids["Hours"]! };
  expect(await before(specs, "Spent")).toBeNull();
  await client.database.changeType({ ...hours, type: "checkbox", emptying: 1 });
  await vi.waitFor(() => expect(works(tasks, "Tight")).toBe(false));

  // The one at fault is in the Specs, what it needs in the Tasks.
  const needed = {
    databaseId: tasks.id,
    property: { id: hours.propertyId, name: "Hours", type: "checkbox" },
    was: "number",
  };
  expect(await before(specs, "Spent")).toEqual(needed);
  expect(await before(specs, "Left")).toEqual(needed);
  expect(await before(tasks, "Tight")).toEqual(needed);
  const window = await DatabaseWindow.open(loom, tasks.id);
  const { asks, changes } = await client.database.giveTypeBack({ ...hours, type: "number" });
  expect(asks).toBeNull();
  await vi.waitFor(() => expect(works(tasks, "Tight")).toBe(true));
  await vi.waitFor(() => expect(window.values(mast.id)[hours.propertyId]).toBe(4.5));
  expect((await client.database.takeBack({ changes })).left).toEqual([]);
  await vi.waitFor(() => expect(works(specs, "Spent")).toBe(false));

  // In the Trash nothing gets another type: the Database has to come back first.
  await client.page.remove({ pageId: tasks.id });
  expect(await before(specs, "Spent")).toBeNull();
});

test("A Database's other type goes through though one that reads it is in the Trash", async () => {
  const { specs, tasks, formula } = await specsAndTasks();
  await formula(specs, "Built", 'COUNTIF([Tasks].[Stage],"Built")');
  await loom.client.page.remove({ pageId: specs.id });
  const stage = { databaseId: tasks.id, propertyId: tasks.ids["Stage"]! };
  await loom.client.database.changeType({ ...stage, type: "text" });
  await vi.waitFor(() => expect(list.property(tasks.id, "Stage").type).toBe("text"));
});

test("Every window hears what a Database is called and has, until it is gone for good", async () => {
  const { specs, tasks, formula } = await specsAndTasks();
  const { client } = loom;
  await formula(specs, "Hours", "SUM([Tasks].[Hours])");
  const line = () => list.formula(specs.id, "Hours");
  await client.page.update({ pageId: tasks.id, client: "window", title: "Jobs" });
  await vi.waitFor(() => expect(line().line).toBe("SUM([Jobs].[Hours])"));
  await client.database.changeProperty({
    databaseId: tasks.id,
    propertyId: tasks.ids["Hours"]!,
    name: "Days",
  });
  await vi.waitFor(() => expect(line().line).toBe("SUM([Jobs].[Days])"));
  await client.page.remove({ pageId: tasks.id });
  expect(list.get(tasks.id)?.name).toBe("Jobs");
  await client.trash.deleteForGood({ ids: [tasks.id] });
  await vi.waitFor(() => expect(list.get(tasks.id)).toBeUndefined());
  expect(line()).toMatchObject({
    line: "SUM([#REF!].[#REF!])",
    problem: { message: "A Property it reads was deleted for good." },
  });
});
