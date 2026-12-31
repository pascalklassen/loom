// A Database's history, and a row's, over the wire: what each Version says was changed
// and by whom, and what going back to one brings back, asks and leaves out. The words
// for a change are in packages/databases/src/setup-changes.test.ts.

import type {
  OpenedVersion,
  Page,
  PropertyType,
  RowValues,
  StoredValue,
  TrashEntry,
} from "@loom/contract";
import { conditionsIn, optionsOf, propertiesOf } from "@loom/databases";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { turnOf } from "../testing/claude-calls.ts";
import { DatabaseWindow } from "../testing/database-window.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let clock = new Date(2026, 6, 15, 9).getTime();
let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"], { clock: new Date(clock) });
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "Boats" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

/** Long enough that what comes next is another sitting. */
const later = () => server.setClock(new Date((clock += 60 * 60_000)));
const place = (parentId: string | null = null) => ({ projectId, workspaceId: null, parentId });
const newDatabase = (title = "Boats") =>
  loom.client.page.create({ ...place(), title, database: true });

async function databaseOf(properties: Record<string, PropertyType>) {
  const { client } = loom;
  const database = await newDatabase();
  const databaseId = database.id;
  const ids: Record<string, string> = {};
  const add = async (name: string, type: PropertyType) => {
    const { property } = await client.database.addProperty({ databaseId, name, type });
    ids[name] = property.id;
    return property;
  };
  for (const [name, type] of Object.entries(properties)) await add(name, type);
  const window = await DatabaseWindow.open(loom, databaseId);
  return {
    database,
    databaseId,
    window,
    ids,
    add,
    of: (name: string) => ({ databaseId, propertyId: ids[name]! }),
    row: async (title: string, values: Record<string, StoredValue> = {}) =>
      client.page.create({
        ...place(databaseId),
        title,
        values: Object.fromEntries(
          Object.entries(values).map(([name, value]) => [ids[name]!, value]),
        ),
      }),
    set: (row: Page, values: Record<string, StoredValue | null>) =>
      client.database.setValues({
        rows: [
          {
            page: row.id,
            values: Object.fromEntries(
              Object.entries(values).map(([name, value]) => [ids[name]!, value]),
            ),
          },
        ],
      }),
    /** What there is now, as a window has it. */
    now: async () => {
      const { setup } = await DatabaseWindow.open(loom, databaseId);
      return setup!;
    },
  };
}

const versions = ({ id }: Page) => loom.client.page.versions({ pageId: id });
const open = ({ id }: Page, versionId: number): Promise<OpenedVersion> =>
  loom.client.page.version({ pageId: id, versionId });
const newest = async (page: Page) => (await versions(page))[0]!;
/** The history in short: who, and what they did. */
const told = async (page: Page) =>
  (await versions(page)).map(({ by, did = [] }) => [by.kind, ...did]);

async function trash(): Promise<TrashEntry[]> {
  for await (const { type, data } of await loom.client.trash.list()) {
    if (type === "snapshot") return data;
  }
  throw new Error("The stream ended");
}

const isWidth = (words: string) => words.startsWith("Changed how wide");

test("every change the person makes to a setup is in a Version, in words", async () => {
  const { client } = loom;
  const { database, databaseId, of, add, now } = await databaseOf({});
  const people = await newDatabase("People");
  /** The same once it is opened, which has all of it. */
  let opened: string[] | undefined;
  /** What a sitting of its own did. */
  const did = async (act: () => Promise<unknown>) => {
    await later();
    await act();
    const version = await newest(database);
    expect(version.by.kind).toBe("person");
    opened = (await open(database, version.id)).did;
    expect(opened!.filter((all) => version.did!.includes(all) || !isWidth(all))).toEqual(
      version.did,
    );
    return version.did;
  };
  expect((await newest(database)).did).toEqual([]);
  expect(await did(() => add("Price", "text"))).toEqual(["Added Price"]);
  const change = (name: string, to: object) => () =>
    client.database.changeProperty({ ...of(name), ...to });
  expect(await did(change("Price", { name: "Cost" }))).toEqual(["Renamed Price to Cost"]);
  const type = "number" as const;
  expect(await did(() => client.database.changeType({ ...of("Price"), type }))).toEqual([
    "Changed Cost to Number",
  ]);
  expect(await did(change("Price", { look: "euro", decimals: 0 }))).toEqual([
    "Changed how Cost looks",
  ]);
  expect(await did(() => client.database.removeProperty(of("Price")))).toEqual(["Deleted Cost"]);
  expect(await did(() => client.trash.restore({ id: of("Price").propertyId }))).toEqual([
    "Restored Cost",
  ]);

  expect(await did(() => add("Owner", "pages"))).toEqual(["Added Owner"]);
  expect(await did(change("Owner", { linksTo: people.id, single: true }))).toEqual([
    "Owner links only to People",
    "Owner links to one Page",
  ]);

  await add("Size", "choice");
  const size = of("Size");
  const small = await client.database.addOption({ ...size, name: "Small" });
  expect(await did(() => client.database.addOption({ ...size, name: "Large" }))).toEqual([
    "Added Large to Size",
  ]);
  const optionId = small.option.id;
  expect(
    await did(() =>
      client.database.changeOption({ ...size, optionId, name: "Tiny", before: null }),
    ),
  ).toEqual(["Renamed Small to Tiny in Size", "Put the values of Size in order"]);
  expect(await did(() => client.database.removeOption({ ...size, optionId }))).toEqual([
    "Deleted Tiny from Size",
  ]);

  let viewId = "";
  expect(
    await did(async () => {
      ({
        view: { id: viewId },
      } = await client.database.addView({ databaseId, name: "Dear" }));
    }),
  ).toEqual(["Added the View “Dear”"]);
  const view = (to: object) => () => client.database.changeView({ databaseId, viewId, ...to });
  const dear = { property: of("Price").propertyId };
  expect(await did(view({ filters: [{ ...dear, test: "filled" }], match: "any" }))).toEqual([
    "Changed the filter of “Dear”",
  ]);
  expect(await did(view({ sorts: [{ ...dear, down: true }], widths: { title: 300 } }))).toEqual([
    "Changed the sorting of “Dear”",
  ]);
  const widths = "Changed how wide the columns of “Dear” are";
  expect(opened).toEqual(["Changed the sorting of “Dear”", widths]);
  expect(await did(view({ widths: {} }))).toEqual([widths]);
  expect(await did(view({ shown: [] }))).toEqual(["Changed which Properties “Dear” shows"]);
  const [table] = (await now()).views;
  expect(await did(view({ name: "Dearest", before: table!.id }))).toEqual([
    "Renamed the View “Dear” to “Dearest”",
    "Put the Views in order",
  ]);
  expect(await did(() => client.database.removeView({ databaseId, viewId }))).toEqual([
    "Deleted the View “Dearest”",
  ]);
});

test("what Claude changes is in a Version of its turn, and an Undo in one of the person's", async () => {
  const { database } = await databaseOf({ Price: "number" });
  const chat = await AgentChat.start(loom, projectId);
  await later();
  const { turn } = await turnOf(
    chat,
    ["read", { page: `/pages/${database.id}` }],
    [
      "change_database",
      {
        database: `/pages/${database.id}`,
        add: [{ name: "Size", type: "choice", choices: ["Small"] }],
      },
    ],
  );
  expect((await told(database))[0]).toEqual(["session", "Added Size"]);
  await loom.client.session.undoTurn({ sessionId: chat.id, turn, again: false });
  expect((await told(database)).slice(0, 2)).toEqual([
    ["person", "Deleted Size"],
    ["session", "Added Size"],
  ]);
});

test("a Page that became a Database says so", async () => {
  const page = await loom.client.page.create({ ...place(), title: "Boats" });
  await later();
  await loom.client.database.make({ pageId: page.id });
  expect((await newest(page)).did).toEqual(["Made it a Database"]);
});

const inWords = (properties: OpenedVersion["properties"]) =>
  properties?.map(({ name, type }) => `${name} (${type})`);

test("a row's Version has its values with the Properties as they were then", async () => {
  const { client } = loom;
  const { databaseId, of, row, set, ids, add } = await databaseOf({ Length: "text", Crew: "text" });
  const ark = await row("Ark", { Length: "12", Crew: "Kim" });
  await later();
  await set(ark, { Crew: "Robin" });
  await later();
  await client.database.changeProperty({ ...of("Length"), name: "Keel" });
  await client.database.changeType({ ...of("Length"), type: "number" });
  await add("Launched", "date");
  await client.database.removeProperty(of("Crew"));

  const [now, second, first] = await versions(ark);
  const opened = await open(ark, second!.id);
  expect(opened.content.values).toEqual({ [ids["Length"]!]: "12", [ids["Crew"]!]: "Robin" });
  expect(opened.before?.values).toEqual({ [ids["Length"]!]: "12", [ids["Crew"]!]: "Kim" });
  expect(inWords(opened.properties)).toEqual(["Length (text)", "Crew (text)"]);
  expect(inWords(opened.propertiesBefore)).toEqual(["Length (text)", "Crew (text)"]);
  expect((await open(ark, first!.id)).before).toBeNull();

  const today = await open(ark, now!.id);
  expect(today.content.values).toEqual({ [ids["Length"]!]: 12 });
  expect(inWords(today.properties)).toEqual(["Keel (number)", "Launched (date)"]);
  expect(inWords(today.propertiesBefore)).toEqual(["Length (text)", "Crew (text)"]);

  // Deleted for good, they are still called what they were.
  await client.trash.deleteForGood({ ids: [ids["Crew"]!] });
  expect(inWords((await open(ark, second!.id)).properties)).toEqual([
    "Length (text)",
    "Crew (text)",
  ]);
  // With their Database gone, nobody can say any more.
  await client.page.move({ pageId: ark.id, to: { in: place() } });
  await client.page.remove({ pageId: databaseId });
  await client.trash.deleteForGood({ ids: [databaseId] });
  const alone = await open(ark, second!.id);
  expect(Object.keys(alone.content.values!)).toHaveLength(2);
  expect(alone.properties ?? []).toEqual([]);
});

// -- going back

const restore = ({ id }: Page, versionId: number, emptying: Record<string, number> = {}) =>
  loom.client.page.restore({ pageId: id, versionId, emptying });
const takeBack = (changes: number[]) => loom.client.database.takeBack({ changes });
/** A setup by its names, without what is in the Trash. */
const inShort = async (now: () => Promise<OpenedVersion["content"]["setup"] & object>) => {
  const setup = await now();
  const nameOf = (id: string) => setup.properties.find((each) => each.id === id)?.name ?? id;
  return {
    properties: propertiesOf(setup).map((property) =>
      [property.name, property.type, ...optionsOf(property).map(({ name }) => name)].join(" "),
    ),
    views: setup.views.map(({ name, shown, filters, sorts }) => ({
      name,
      shown: shown
        .filter((id) => !setup.properties.find((each) => each.id === id)?.deleted)
        .map(nameOf),
      filters: conditionsIn(filters).map((each) => `${nameOf(each.property)} ${each.test}`),
      sorts: sorts.map(({ property }) => nameOf(property)),
    })),
  };
};

test("which Date is the due date is in the history, and goes back with a Version", async () => {
  const { client } = loom;
  const { database, databaseId, of, ids, now } = await databaseOf({ Due: "date", Bought: "date" });
  const mark = (name: string | null) =>
    client.database.setDueDate({ databaseId, propertyId: name && ids[name]! });
  const none = await newest(database);
  await later();
  await mark("Due");
  const due = await newest(database);
  expect(due.did).toEqual(["Made Due the due date"]);

  await later();
  await mark("Bought");
  await client.database.removeProperty(of("Due"));
  const done = await restore(database, due.id);
  expect(done).toMatchObject({ restored: true, left: [] });
  expect((await now()).dueDate).toBe(ids["Due"]);
  await takeBack(done.changes);
  expect((await now()).dueDate).toBe(ids["Bought"]);
  await restore(database, none.id);
  expect((await now()).dueDate).toBeUndefined();

  // Its Date is gone for good.
  await mark("Bought");
  await client.database.removeProperty(of("Due"));
  await client.trash.deleteForGood({ ids: [ids["Due"]!] });
  expect((await restore(database, due.id)).left).toEqual([
    { what: "property", property: "Due" },
    { what: "due-date" },
  ]);
  expect((await now()).dueDate).toBe(ids["Bought"]);
});

test("what Quick note asks for is in the history, goes back with a Version, and is copied", async () => {
  const { client } = loom;
  const { database, databaseId, ids, of, now } = await databaseOf({
    Length: "number",
    Seen: "date",
    Site: "web",
  });
  const pick = (...names: string[]) =>
    client.database.setQuickEntry({ databaseId, properties: names.map((name) => ids[name]!) });
  await expect(pick("Site")).rejects.toThrow("Property");
  await later();
  await pick("Seen", "Length");
  const both = await newest(database);
  expect(both.did).toEqual(["Changed what Quick note asks for"]);

  await later();
  await client.database.removeProperty(of("Seen"));
  await client.database.setQuickEntry({ databaseId, properties: null });
  expect((await now()).quickEntry).toBeUndefined();
  const done = await restore(database, both.id);
  expect(done).toMatchObject({ restored: true, left: [] });
  expect((await now()).quickEntry).toEqual([ids["Seen"], ids["Length"]]);
  await takeBack(done.changes);
  expect((await now()).quickEntry).toBeUndefined();

  // A copy has its own Properties, and none that is in the Trash.
  await restore(database, both.id);
  await client.database.removeProperty(of("Length"));
  const copy = await client.page.saveAsTemplate({ pageId: databaseId });
  const { setup } = await DatabaseWindow.open(loom, copy.id);
  expect(setup!.quickEntry).toEqual([setup!.properties.find(({ name }) => name === "Seen")!.id]);
  expect(setup!.quickEntry).not.toEqual([ids["Seen"]]);
});

test("how rows wait for each other is in the history, and goes back with a Version", async () => {
  const { client } = loom;
  const { database, databaseId, ids, now } = await databaseOf({ On: "date" });
  const { property: after } = await client.database.addProperty({
    databaseId,
    name: "After",
    type: "pages",
    linksTo: databaseId,
  });
  const set = (waits: Parameters<typeof client.database.setWaits>[0]["waits"]) =>
    client.database.setWaits({ databaseId, waits });
  const waits = { by: after.id, moves: { from: ids["On"]!, until: null } };
  await later();
  await set(waits);
  const waiting = await newest(database);
  expect(waiting.did).toEqual(["Had rows wait for others by After"]);
  await later();
  await set({ ...waits, moves: null });
  expect((await newest(database)).did).toEqual([
    "Had rows that wait for others stay where they are",
  ]);
  await later();
  await set(null);
  expect((await newest(database)).did).toEqual(["Had rows no longer wait for others by After"]);

  const done = await restore(database, waiting.id);
  expect(done).toMatchObject({ restored: true, left: [] });
  expect((await now()).waits).toEqual(waits);
  await takeBack(done.changes);
  expect((await now()).waits).toBeUndefined();

  // Its Date is gone for good.
  await client.database.removeProperty({ databaseId, propertyId: ids["On"]! });
  await client.trash.deleteForGood({ ids: [ids["On"]!] });
  expect((await restore(database, waiting.id)).left).toContainEqual({ what: "waits" });
});

test("what the rows' titles are called goes back with a Version, also where a Property took the name", async () => {
  const { client } = loom;
  const { database, databaseId, of, now } = await databaseOf({ Boat: "text" });
  const plain = await newest(database);
  await later();
  await client.database.renameTitle({ databaseId, name: "Vessel" });
  expect((await newest(database)).did).toEqual(["Renamed Title to Vessel"]);
  const names = async () => {
    const { titleName, properties } = await now();
    return [titleName, ...properties.map(({ name }) => name)];
  };
  const done = await restore(database, plain.id);
  expect(done).toMatchObject({ restored: true, left: [] });
  expect(await names()).toEqual([undefined, "Boat"]);
  await takeBack(done.changes);
  expect(await names()).toEqual(["Vessel", "Boat"]);

  // Each has the other's name.
  await client.database.changeProperty({ ...of("Boat"), name: "Title" });
  await client.database.renameTitle({ databaseId, name: "Boat" });
  expect(await names()).toEqual(["Boat", "Title"]);
  expect((await restore(database, plain.id)).left).toEqual([]);
  expect(await names()).toEqual([undefined, "Boat"]);
});

test("going back brings a setup back whole, in one step that one Undo takes back", async () => {
  const { client } = loom;
  const { database, databaseId, of, add, now, ids, window, row } = await databaseOf({
    Price: "number",
    Size: "choice",
    State: "status",
  });
  const small = await client.database.addOption({ ...of("Size"), name: "Small" });
  const ark = await row("Ark", { Price: 12 });
  const { view } = await client.database.addView({ databaseId, name: "Dear" });
  await client.database.changeView({
    databaseId,
    viewId: view.id,
    filters: [{ property: ids["Price"]!, test: "filled" }],
    sorts: [{ property: ids["Price"]!, down: true }],
    shown: [ids["Price"]!],
  });
  const before = await inShort(now);
  const old = await newest(database);

  await later();
  await client.database.changeProperty({ ...of("Price"), name: "Cost" });
  await client.database.changeProperty({ ...of("Size"), name: "Price" });
  await client.database.changeOption({
    ...of("Size"),
    optionId: small.option.id,
    name: "Tiny",
  });
  await client.database.removeProperty(of("State"));
  await add("Due", "date");
  const [table] = (await now()).views;
  await client.database.removeView({ databaseId, viewId: view.id });
  await client.database.changeView({ databaseId, viewId: table!.id, name: "Dear" });
  await client.database.addView({ databaseId, name: "Late" });
  const between = await inShort(now);
  expect(between).not.toEqual(before);

  const heard = window.deltas.length;
  const done = await restore(database, old.id);
  expect(done).toMatchObject({ restored: true, asks: [], left: [] });
  expect(await inShort(now)).toEqual(before);
  await vi.waitFor(() => expect(window.deltas).toHaveLength(heard + 1));
  expect(window.holds(ark)).toMatchObject({ Price: 12 });
  // What came since is in the Trash, and what is back isn't.
  const inTrash = (await trash()).flatMap((entry) =>
    entry.kind === "property" && entry.databaseId === databaseId ? entry.property.name : [],
  );
  expect(inTrash).toEqual(["Due"]);
  const [restored] = await versions(database);
  expect(restored).toMatchObject({
    by: { kind: "person" },
    reason: { type: "restored", at: old.at },
  });
  expect(restored!.did).toEqual(
    expect.arrayContaining(["Renamed Cost to Price", "Restored State", "Deleted Due"]),
  );
  expect(await restore(database, old.id)).toMatchObject({ restored: false, changes: [] });

  const back = await takeBack(done.changes);
  expect(back.left).toEqual([]);
  expect(await inShort(now)).toEqual(between);
});

test("which Template every new row starts from goes back too, as long as that is there", async () => {
  const { client } = loom;
  const { database, databaseId, now } = await databaseOf({ State: "status" });
  const newTemplate = (title: string) =>
    client.page.create({ ...place(databaseId), title, template: true });
  const [bug, chore] = [await newTemplate("Bug"), await newTemplate("Chore")];
  const every = (template: string | null) =>
    client.database.setEveryTemplate({ databaseId, template });
  await every(bug.id);
  const old = await newest(database);
  await later();
  await every(chore.id);
  const done = await restore(database, old.id);
  expect(done).toMatchObject({ restored: true, left: [] });
  expect((await now()).everyTemplate).toBe(bug.id);
  await takeBack(done.changes);
  expect((await now()).everyTemplate).toBe(chore.id);
  await client.page.remove({ pageId: bug.id });
  const { left } = await restore(database, old.id);
  expect(left).toEqual([{ what: "every-template" }]);
  expect((await now()).everyTemplate).toBe(chore.id);
});

test("names that were swapped go back too, a View's as well", async () => {
  const { client } = loom;
  const { database, databaseId, of, now } = await databaseOf({ Length: "text", Width: "text" });
  const [table] = (await now()).views;
  const { view } = await client.database.addView({ databaseId, name: "Other" });
  const before = await inShort(now);
  const old = await newest(database);
  await later();
  const call = (name: string, to: string) =>
    client.database.changeProperty({ ...of(name), name: to });
  const callView = (viewId: string, name: string) =>
    client.database.changeView({ databaseId, viewId, name });
  for (const to of ["Depth", "Width"]) {
    if (to === "Width") await call("Width", "Length");
    await call("Length", to);
  }
  await callView(view.id, "Third");
  await callView(table!.id, "Other");
  await callView(view.id, "Table");
  expect(await restore(database, old.id)).toMatchObject({ restored: true, left: [] });
  expect(await inShort(now)).toEqual(before);
});

test("Undo of a restore gives each thing its name again, or says which it has now", async () => {
  const { client } = loom;
  const { database, databaseId, of, add, now } = await databaseOf({ P: "text" });
  const first = (await now()).views[0]!;
  const old = await newest(database);
  await later();
  const p = of("P");
  await client.database.changeProperty({ ...p, name: "Old" });
  await add("P", "number");
  await client.database.changeView({ databaseId, viewId: first.id, name: "Old" });
  await client.database.addView({ databaseId, name: first.name });
  const between = await inShort(now);

  const done = await restore(database, old.id);
  expect(done).toMatchObject({ restored: true, left: [] });
  expect((await inShort(now)).properties).toEqual(["P text"]);
  const back = await takeBack(done.changes);
  expect(back.left).toEqual([]);
  expect(await inShort(now)).toEqual(between);
  await takeBack(back.changes);
  expect((await inShort(now)).properties).toEqual(["P text"]);

  // Where someone else has taken it meanwhile, the name it is back with is said.
  const deleted = await client.database.removeProperty(p);
  await add("P", "date");
  expect((await takeBack(deleted.changes)).left).toEqual([
    { page: databaseId, left: [{ what: "renamed", name: "P", now: "P 2" }] },
  ]);
});

test("a value that is back with a Version stays out of the rows that lost it, whatever is undone", async () => {
  const { client } = loom;
  const { database, databaseId, of, row, set, window } = await databaseOf({
    Color: "choice",
    Note: "text",
  });
  const colour = of("Color");
  const blue = await client.database.addOption({ ...colour, name: "Blue" });
  const red = await client.database.addOption({ ...colour, name: "Red" });
  const ark = await row("Ark", { Color: blue.option.id });
  const bee = await row("Bee", { Color: blue.option.id });
  const old = await newest(database);
  await later();
  await client.database.removeOption({ ...colour, optionId: blue.option.id });
  expect(await restore(database, old.id)).toMatchObject({ restored: true, left: [] });
  await vi.waitFor(() => expect(window.setup!.properties[0]!.options![0]!.deleted).toBe(false));
  const heldBy = (page: Page) => window.holds(page)["Color"] ?? null;
  expect([ark, bee].map(heldBy)).toEqual([null, null]);

  // Something else of the row is undone, or of the Property, or the row was away.
  const note = await set(ark, { Note: "Leaks" });
  expect((await takeBack(note.changes)).left).toEqual([]);
  const gone = await client.database.removeOption({ ...colour, optionId: red.option.id });
  expect((await takeBack(gone.changes)).left).toEqual([]);
  await client.page.remove({ pageId: bee.id });
  await client.trash.restore({ id: bee.id });
  await vi.waitFor(() => expect(window.setup!.properties[0]!.options![1]!.deleted).toBe(false));
  const again = await DatabaseWindow.open(loom, databaseId);
  expect([ark, bee].map((page) => again.holds(page)["Color"] ?? null)).toEqual([null, null]);
});

test("values that an old type can't hold are asked for first, and kept in the Trash", async () => {
  const { client } = loom;
  const { database, of, row, set, window, ids, now } = await databaseOf({ Length: "number" });
  const [ark, bee, cog] = [
    await row("Ark", { Length: 12 }),
    await row("Bee", { Length: 3 }),
    await row("Cog"),
  ];
  const old = await newest(database);
  await later();
  await client.database.changeType({ ...of("Length"), type: "text" });
  await client.database.changeProperty({ ...of("Length"), name: "Keel" });
  await set(bee, { Length: "about 300" });
  const id = ids["Length"]!;
  const changed = await versions(database);

  const asked = await restore(database, old.id);
  expect(asked).toEqual({
    restored: false,
    asks: [
      {
        propertyId: id,
        property: "Keel",
        type: "number",
        values: 2,
        misfits: 1,
        examples: ["about 300"],
      },
    ],
    left: [],
    changes: [],
  });
  // Nothing of it happened, not even the name.
  expect(propertiesOf(await now()).map(({ name }) => name)).toEqual(["Keel"]);
  expect(await versions(database)).toEqual(changed);
  // One more doesn't fit by now, so it asks again.
  await set(cog, { Length: "a lot" });
  expect((await restore(database, old.id, { [id]: 1 })).asks).toMatchObject([{ misfits: 2 }]);

  await vi.waitFor(() => expect(window.holds(cog)["Keel"]).toBe("a lot"));
  const heard = window.deltas.length;
  const done = await restore(database, old.id, { [id]: 2 });
  expect(done).toMatchObject({ restored: true, asks: [], left: [] });
  await vi.waitFor(() => expect(window.holds(ark)["Length"]).toBe(12));
  expect(window.deltas).toHaveLength(heard + 1);
  expect([bee, cog].map((each) => window.holds(each))).toEqual([{}, {}]);
  const kept = (await trash()).find(
    (entry) => entry.kind === "property" && entry.databaseId === database.id,
  );
  expect(kept).toMatchObject({ property: { name: "Keel (Text)", type: "text" }, values: 3 });
  // A row that followed has a Version of its own, which doesn't say that it was restored.
  expect(await newest(bee)).toMatchObject({ by: { kind: "person" }, reason: null });

  expect((await takeBack(done.changes)).left).toEqual([]);
  await vi.waitFor(() => expect(window.holds(bee)["Keel"]).toBe("about 300"));
  expect(window.holds(cog)["Keel"]).toBe("a lot");
  expect((await trash()).filter((entry) => entry.id === kept!.id)).toEqual([]);
});

test("a value that came since is asked for where rows have it, and a Task keeps its part", async () => {
  const { client } = loom;
  const { database, of, row, set, window, now, ids } = await databaseOf({
    Size: "choice",
    State: "status",
    Needs: "tags",
  });
  const option = async (name: string, value: string, part?: "doing") =>
    (await client.database.addOption({ ...of(name), name: value, ...(part ? { part } : {}) }))
      .option.id;
  const [small, van] = [await option("Size", "Small"), await option("Needs", "Van")];
  const old = await newest(database);
  await later();
  const [large, review, crane] = [
    await option("Size", "Large"),
    await option("State", "In review", "doing"),
    await option("Needs", "Crane"),
  ];
  await option("Size", "Nobody's");
  const ark = await row("Ark", { Size: small, Needs: [van] });
  const bee = await row("Bee", { Size: large, State: review, Needs: [van, crane] });
  await set(ark, { Size: small });

  const { asks } = await restore(database, old.id);
  expect(asks.map(({ property, misfits, examples }) => [property, misfits, ...examples])).toEqual([
    ["Size", 1, "Large"],
    ["State", 1, "In review"],
    ["Needs", 1, "Van, Crane"],
  ]);
  const emptying = Object.fromEntries(asks.map(({ propertyId, misfits }) => [propertyId, misfits]));
  const done = await restore(database, old.id, emptying);
  expect(done.left).toEqual([]);
  expect((await inShort(now)).properties).toEqual([
    "Size choice Small",
    "State status To do In progress Done",
    "Needs tags Van",
  ]);
  const doing = optionsOf((await now()).properties.find(({ id }) => id === ids["State"])!)[1]!.id;
  await vi.waitFor(() => expect(window.holds(bee)).toEqual({ State: doing, Needs: [van] }));
  expect(window.holds(ark)).toMatchObject({ Size: small, Needs: [van] });
  await takeBack(done.changes);
  await vi.waitFor(() =>
    expect(window.holds(bee)).toEqual({ Size: large, State: review, Needs: [van, crane] }),
  );
});

test("what was deleted for good, or can't be again, stays as it is and is named", async () => {
  const { client } = loom;
  const people = await newDatabase("People");
  const { database, databaseId, of, ids, now, row, set } = await databaseOf({
    Price: "number",
    Owner: "pages",
  });
  await client.database.changeProperty({ ...of("Owner"), linksTo: people.id });
  const [table] = (await now()).views;
  await client.database.changeView({
    databaseId,
    viewId: table!.id,
    filters: [{ property: ids["Price"]!, test: "filled" }],
    sorts: [{ property: ids["Price"]!, down: false }],
    shown: [ids["Price"]!, ids["Owner"]!],
    widths: { [ids["Price"]!]: 200 },
  });
  const old = await newest(database);
  await later();
  await client.database.removeProperty(of("Price"));
  await client.trash.deleteForGood({ ids: [ids["Price"]!] });
  await client.database.changeProperty({ ...of("Owner"), linksTo: null });
  await client.database.changeView({ databaseId, viewId: table!.id, shown: [], filters: [] });
  await set(await row("Ark"), { Owner: [database.id] });

  const done = await restore(database, old.id);
  expect(done.left).toEqual([
    { what: "property", property: "Price" },
    { what: "limit", property: "Owner" },
  ]);
  expect(await inShort(now)).toEqual({
    properties: ["Owner pages"],
    views: [{ name: "Table", shown: ["Owner"], filters: [], sorts: [] }],
  });
  expect(await restore(database, old.id)).toMatchObject({ restored: false, left: done.left });
});

test("another Property is the Status by now, and trades places with the old one", async () => {
  const { client } = loom;
  const { database, of, now } = await databaseOf({ State: "status", Phase: "choice" });
  const before = (await inShort(now)).properties;
  const old = await newest(database);
  await later();
  await client.database.changeType({ ...of("State"), type: "text" });
  await client.database.changeType({ ...of("Phase"), type: "status" });
  expect(await restore(database, old.id)).toMatchObject({ restored: true, asks: [], left: [] });
  expect((await inShort(now)).properties).toEqual(before);
});

test("a Property that Claude's Undo took away is back with its Version", async () => {
  const { database, now } = await databaseOf({});
  const chat = await AgentChat.start(loom, projectId);
  await later();
  const { turn } = await turnOf(
    chat,
    ["read", { page: `/pages/${database.id}` }],
    [
      "change_database",
      { database: `/pages/${database.id}`, add: [{ name: "Size", type: "text" }] },
    ],
  );
  const old = await newest(database);
  await loom.client.session.undoTurn({ sessionId: chat.id, turn, again: false });
  expect((await inShort(now)).properties).toEqual([]);
  expect(await restore(database, old.id)).toMatchObject({ restored: true, left: [] });
  expect((await inShort(now)).properties).toEqual(["Size text"]);
});

test("a Page from before it was a Database, and one that was a Database once", async () => {
  const { client } = loom;
  const page = await client.page.create({ ...place(), title: "Boats" });
  const plain = await newest(page);
  await later();
  const { changes } = await client.database.make({ pageId: page.id });
  const made = await newest(page);
  await later();
  await takeBack(changes);
  const isDatabase = async () =>
    (await open(page, (await newest(page)).id)).content.setup !== undefined;
  expect(await isDatabase()).toBe(false);
  expect(await restore(page, made.id)).toMatchObject({ restored: true, left: [] });
  expect(await isDatabase()).toBe(true);
  expect(await restore(page, plain.id)).toMatchObject({ restored: true, left: [] });
  expect(await isDatabase()).toBe(false);

  // Once it has Properties it stays one: only its title goes back.
  await restore(page, made.id);
  await client.database.addProperty({ databaseId: page.id, type: "text" });
  await client.page.update({ pageId: page.id, client: "here", title: "Ships" });
  expect(await restore(page, plain.id)).toMatchObject({
    restored: true,
    left: [{ what: "database" }],
  });
  expect(await isDatabase()).toBe(true);
});

test("a row holds again what it held, as far as its Properties are there and it fits", async () => {
  const { client } = loom;
  const { of, row, set, window, add } = await databaseOf({
    Length: "text",
    Crew: "text",
    Berth: "text",
    Needs: "tags",
    Owner: "pages",
    Gone: "text",
  });
  const tag = async (name: string) =>
    (await client.database.addOption({ ...of("Needs"), name })).option.id;
  const [van, crane] = [await tag("Van"), await tag("Crane")];
  const [kim, robin] = [await row("Kim"), await row("Robin")];
  const ark = await row("Ark", {
    Length: "about 300",
    Crew: "Kim",
    Needs: [van, crane],
    Owner: [kim.id, robin.id],
    Gone: "x",
  });
  const old = await newest(ark);
  await later();
  await client.database.changeType({ ...of("Length"), type: "number", emptying: 1 });
  await client.database.removeOption({ ...of("Needs"), optionId: crane });
  await client.page.remove({ pageId: robin.id });
  await client.database.removeProperty(of("Gone"));
  await add("Since", "text");
  await set(ark, {
    Length: 4,
    Crew: "Robin",
    Berth: "9",
    Needs: null,
    Owner: null,
    Since: "stays",
  });

  const done = await restore(ark, old.id);
  expect(done).toMatchObject({ restored: true, asks: [] });
  // The names a line can give: of a value that doesn't fit, one that only partly does, and a Property in the Trash.
  expect(done.left).toEqual(
    ["Length", "Needs", "Owner", "Gone"].map((property) => ({ what: "value", property })),
  );
  await vi.waitFor(() =>
    expect(window.holds(ark)).toEqual({
      Length: 4,
      Crew: "Kim",
      Needs: [van],
      Owner: [kim.id],
      Since: "stays",
    }),
  );
  expect(await newest(ark)).toMatchObject({ reason: { type: "restored", at: old.at } });
  await takeBack(done.changes);
  await vi.waitFor(() =>
    expect(window.holds(ark)).toEqual({ Length: 4, Crew: "Robin", Berth: "9", Since: "stays" }),
  );
});

test("a row that moved to another Database gets back what has a Property there", async () => {
  const { client } = loom;
  const from = await databaseOf({ Length: "number", Crew: "text", State: "status" });
  const to = await databaseOf({ length: "number", Berth: "text", Crew: "number" });
  const ark = await from.row("Ark", { Length: 12, Crew: "Kim" });
  const old = await newest(ark);
  await later();
  await client.page.move({ pageId: ark.id, to: { in: place(to.databaseId) } });
  await to.set(ark, { length: 40, Berth: "9" });

  // It is still said what it held there, by the names there.
  const opened = await open(ark, old.id);
  expect(opened.properties!.map(({ name }) => name)).toEqual(["Length", "Crew", "State"]);
  const done = await restore(ark, old.id);
  expect(done.left).toEqual(["Crew", "State"].map((property) => ({ what: "value", property })));
  await vi.waitFor(() => expect(to.window.holds(ark)).toEqual({ length: 12, Berth: "9" }));

  // Out of any Database, it has nowhere to put them.
  await client.page.move({ pageId: ark.id, to: { in: place() } });
  expect((await restore(ark, old.id)).left).toHaveLength(3);
  // Back where it was, it has them again.
  await client.page.move({ pageId: ark.id, to: { in: place(from.databaseId) } });
  await from.set(ark, { Length: 1, Crew: null });
  expect((await restore(ark, old.id)).left).toEqual([]);
  await vi.waitFor(() => expect(from.window.holds(ark)).toMatchObject({ Length: 12, Crew: "Kim" }));
});

test("a Version whose Database is gone for good counts what it can't name", async () => {
  const { client } = loom;
  const { databaseId, row } = await databaseOf({ Length: "text" });
  const ark = await row("Ark", { Length: "12" });
  const old = await newest(ark);
  await later();
  await client.page.move({ pageId: ark.id, to: { in: place() } });
  await client.page.update({ pageId: ark.id, client: "here", title: "Bark" });
  await client.page.remove({ pageId: databaseId });
  await client.trash.deleteForGood({ ids: [databaseId] });
  expect(await restore(ark, old.id)).toMatchObject({
    restored: true,
    left: [{ what: "value", property: "" }],
  });
  const values: RowValues | undefined = (await open(ark, old.id)).content.values;
  expect(Object.values(values ?? {})).toEqual(["12"]);
});
