// Templates over the wire: Pages that others are copied from. What each has to be left out
// of is a promise, so every list and count there is gets asked. What Claude does with them
// is in src/tools/templates-wire.test.ts.

import {
  everyTemplateOf,
  outsideTemplates,
  pagesUnder,
  rowsIn,
  templatesOf,
  viewBlockSettings,
  viewSettings,
  type Page,
  type PropertyType,
  type StoredValue,
} from "@loom/contract";
import { formulasAmong, valuesOverTemplate } from "@loom/databases";
import { pagesLinkedIn, readPage, stepsBetween, viewsIn, type PageDoc } from "@loom/pages";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { DatabaseWindow } from "../testing/database-window.ts";
import { DatabaseList } from "../testing/linked-databases.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { line, lineOf, linkTo, styled, type Block } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
beforeAll(async () => {
  server = await spawnServer();
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "House" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

async function now<T>(stream: AsyncIterable<{ type: string; data: unknown }>): Promise<T> {
  for await (const event of stream) if (event.type === "snapshot") return event.data as T;
  throw new Error("The stream ended");
}
const pages = async () => now<Page[]>(await loom.client.page.list());
const pageOf = async (id: string) => (await pages()).find((page) => page.id === id);
const inside = async ({ id }: Page) => pagesUnder(await pages(), id);

const directly = () => ({ projectId, workspaceId: null, parentId: null });
const within = ({ id }: Page) => ({ projectId, workspaceId: null, parentId: id });
const create = (input: Parameters<typeof loom.client.page.create>[0]) =>
  loom.client.page.create(input);
const newDatabase = (title: string) => create({ ...directly(), title, database: true });
const newTemplate = (database: Page, title: string) =>
  create({ ...within(database), title, template: true });
const add = async (database: Page, name: string, type: PropertyType) =>
  (await loom.client.database.addProperty({ databaseId: database.id, name, type })).property;
const option = async (database: Page, propertyId: string, name: string) =>
  (await loom.client.database.addOption({ databaseId: database.id, propertyId, name })).option.id;
const fill = (row: Page, values: Record<string, StoredValue | null>) =>
  loom.client.database.setValues({ rows: [{ page: row.id, values }] });
const opened = async ({ id }: Page) =>
  now<{ doc: PageDoc; version: number }>(await loom.client.page.subscribe({ pageId: id }));
const docOf = async (page: Page) => readPage((await opened(page)).doc);
const saysOf = async (page: Page) => (await docOf(page)).textContent;
const holds = async (row: Page) => (await DatabaseWindow.open(loom, row.parentId!)).holds(row);
const setupOf = async (page: Page) => (await DatabaseWindow.open(loom, page.id)).setup!;
const propertyNames = async (page: Page) =>
  (await setupOf(page)).properties.map(({ name }) => name);
/** Has a Page say this, whatever it said. */
async function write(page: Page, ...blocks: (string | Block)[]) {
  const { doc, version } = await opened(page);
  const content = blocks.map((each) => (typeof each === "string" ? line(each) : each));
  const steps = stepsBetween(readPage(doc), readPage({ type: "doc", content }));
  const { accepted } = await loom.client.page.write({
    pageId: page.id,
    client: "test",
    version,
    steps: steps.map((step) => step.toJSON() as { stepType: string }),
  });
  expect(accepted).toBe(true);
}

/** A Database of errands with a Template that says something, and a row beside it. */
async function errands() {
  const tasks = await newDatabase("Errands");
  const status = await add(tasks, "Status", "status");
  const size = await add(tasks, "Size", "choice");
  const due = await add(tasks, "Due", "date");
  const small = await option(tasks, size.id, "Small");
  const bug = await newTemplate(tasks, "Bug");
  await write(bug, "What happens?");
  await fill(bug, { [size.id]: small });
  return { tasks, status, size, due, small, bug };
}

test("a Template is directly in a Database or a Project, and nowhere else", async () => {
  const tasks = await newDatabase("Tasks");
  const note = await create({ ...directly(), title: "Note" });
  const bug = await newTemplate(tasks, "Bug");
  const minutes = await create({ ...directly(), title: "Minutes", template: true });
  expect(bug.template).toBe(bug.id);
  const all = await pages();
  expect(templatesOf(all, { databaseId: tasks.id }).map(({ id }) => id)).toEqual([bug.id]);
  expect(templatesOf(all, { projectId }).map(({ id }) => id)).toEqual([minutes.id]);

  const only = "A Template is for a Project or a Database";
  await expect(create({ ...within(note), template: true })).rejects.toThrow(only);
  const move = (page: Page, to: Page) =>
    loom.client.page.move({ pageId: page.id, to: { in: within(to) } });
  await expect(move(bug, note)).rejects.toThrow(only);
  // Its Pages can go anywhere, and are in a Template for as long as they are in one.
  const steps = await create({ ...within(bug), title: "Steps" });
  const first = await create({ ...within(steps), title: "First" });
  expect([steps.template, first.template]).toEqual([bug.id, bug.id]);
  expect(await move(steps, note)).not.toHaveProperty("template");
  expect(await pageOf(first.id)).not.toHaveProperty("template");
  await move(note, bug);
  expect((await inside(bug)).map(({ template }) => template)).toEqual([bug.id, bug.id, bug.id]);
  // From one Database to another it goes along whole.
  const others = await newDatabase("Other tasks");
  await move(bug, others);
  expect(templatesOf(await pages(), { databaseId: others.id })).toHaveLength(1);
});

test("a row from a Template has an empty title, and what the Template says and holds", async () => {
  const { tasks, status, small, bug } = await errands();
  await loom.client.page.setIcon({ pageId: bug.id, icon: "🐞" });
  const row = await create({ ...within(tasks), from: bug.id });
  expect(row).toMatchObject({ title: "", icon: "🐞", parentId: tasks.id });
  expect(row).not.toHaveProperty("template");
  expect(await saysOf(row)).toBe("What happens?");
  const todo = status.options!.find(({ part }) => part === "todo")!.id;
  expect(await holds(row)).toMatchObject({ Status: todo, Size: small });
  // It is a Page of its own from then on.
  await write(bug, "What now?");
  expect(await saysOf(row)).toBe("What happens?");
});

/** A Database of bills with a Template of this title, and the way to a row from it. */
const bills = async (title: string) => {
  const database = await newDatabase("Bills");
  const due = await add(database, "Due", "date");
  const year = await add(database, "Year", "number");
  const template = await newTemplate(database, title);
  const make = (more: object = {}) => create({ ...within(database), from: template.id, ...more });
  return { database, due: due.id, year: year.id, template, make };
};

describe("a Template's title with braces", () => {
  test("takes what a new row holds, given or from the Template", async () => {
    const { due, year, template, make } = await bills('Rent {TEXT([Due],"mmmm")} {Year}');
    await fill(template, { [year]: 2027 });
    expect((await make({ values: { [due]: "2027-07-01" } })).title).toBe("Rent July 2027");
    // Without the day nothing stands for it, and a title of its own is the row's.
    expect((await make()).title).toBe("Rent 2027");
    expect((await make({ title: "Deposit" })).title).toBe("Deposit");
    expect((await pageOf(template.id))!.title).toBe('Rent {TEXT([Due],"mmmm")} {Year}');
  });

  test("gives an empty row that is filled from it one too, which Undo takes back", async () => {
    const { database, due, template } = await bills("Rent {Due}");
    const row = await create({ ...within(database), values: { [due]: "2027-07-01" }, from: null });
    const { changes } = await loom.client.page.startFrom({ pageId: row.id, template: template.id });
    expect((await pageOf(row.id))!.title).toBe("Rent 1 Jul 2027");
    await loom.client.database.takeBack({ changes });
    expect((await pageOf(row.id))!.title).toBe("");
  });

  test("goes on to say a Property that is called something else, until Undo", async () => {
    const { database, due, template } = await bills("Rent {Due} {Skipper}");
    const { changes } = await loom.client.database.changeProperty({
      databaseId: database.id,
      propertyId: due,
      name: "To pay by",
    });
    expect((await pageOf(template.id))!.title).toBe("Rent {To pay by} {Skipper}");
    await loom.client.database.takeBack({ changes });
    expect((await pageOf(template.id))!.title).toBe("Rent {Due} {Skipper}");
  });

  test("is only letters where a Project keeps the Template", async () => {
    const template = await create({ ...directly(), title: "Notes {TODAY()}", template: true });
    expect((await create({ ...directly(), from: template.id })).title).toBe("");
  });
});

test("what starts from a wide Template is wide, and so is a Template made of a wide Page", async () => {
  const { tasks, bug } = await errands();
  await loom.client.page.setWide({ pageId: bug.id, wide: true });
  expect((await create({ ...within(tasks), from: bug.id })).wide).toBe(true);
  expect((await create({ ...within(tasks), from: null })).wide).toBe(false);

  const plan = await create({ ...directly(), title: "Plan" });
  await loom.client.page.setWide({ pageId: plan.id, wide: true });
  const template = await loom.client.page.saveAsTemplate({ pageId: plan.id });
  expect(template.wide).toBe(true);

  const empty = await create(directly());
  await loom.client.page.startFrom({ pageId: empty.id, template: template.id });
  await vi.waitFor(async () => expect(await pageOf(empty.id)).toMatchObject({ wide: true }));
});

test("everything in a Template is copied along, and the copies name each other", async () => {
  const project = await create({ ...directly(), title: "New trip", template: true });
  const packing = await create({ ...within(project), title: "Packing", database: true });
  const bag = await add(packing, "Bag", "choice");
  const blue = await option(packing, bag.id, "Blue");
  const goesWith = await add(packing, "Goes with", "pages");
  await loom.client.database.changeProperty({
    databaseId: packing.id,
    propertyId: goesWith.id,
    linksTo: packing.id,
  });
  const socks = await create({ ...within(packing), title: "Socks", values: { [bag.id]: blue } });
  await create({
    ...within(packing),
    title: "Shoes",
    values: { [goesWith.id]: [socks.id] },
  });
  const spare = await newTemplate(packing, "Spare part");
  await loom.client.database.setEveryTemplate({ databaseId: packing.id, template: spare.id });
  const elsewhere = await create({ ...directly(), title: "Passport" });
  const [first] = (await DatabaseWindow.open(loom, packing.id)).setup!.views;
  await loom.client.database.changeView({
    databaseId: packing.id,
    viewId: first!.id,
    filters: [{ property: bag.id, test: "is", value: blue }],
    sorts: [{ property: bag.id, down: true }],
    widths: { title: 200, [bag.id]: 100 },
  });
  const inText = {
    ...viewBlockSettings.parse({
      shown: [bag.id],
      name: "By bag",
      more: [{ ...viewSettings.parse({ shown: [bag.id] }), name: "All" }],
    }),
    database: packing.id,
    layout: "board" as const,
    by: bag.id,
    folded: [blue, "none"],
    filters: [{ property: bag.id, test: "is", value: blue }],
    widths: { title: 200, [bag.id]: 100 },
  };
  await write(
    project,
    lineOf(styled("See "), linkTo(packing.id), styled(" and "), linkTo(elsewhere.id)),
    { type: "view", attrs: inText },
  );

  const trip = await create({ ...directly(), from: project.id });
  const copies = await inside(trip);
  const copyOf = (title: string) => copies.find((page) => page.title === title)!;
  const list = copyOf("Packing");
  expect(copies.map(({ title }) => title).toSorted()).toEqual([
    "Packing",
    "Shoes",
    "Socks",
    "Spare part",
  ]);
  expect(rowsIn(copies, list).map(({ title }) => title)).toEqual(["Shoes", "Socks"]);
  const originals = (await inside(project)).map(({ id }) => id);
  expect(copies.some(({ id }) => originals.includes(id))).toBe(false);

  const copied = await DatabaseWindow.open(loom, list.id);
  const setup = copied.setup!;
  const [bagThen, goesThen] = setup.properties;
  const blueThen = bagThen!.options![0]!.id;
  expect(bagThen!.id).not.toBe(bag.id);
  expect(blueThen).not.toBe(blue);
  expect(goesThen).toMatchObject({ name: "Goes with", linksTo: list.id });
  expect(copied.holds(copyOf("Socks"))).toEqual({ Bag: blueThen });
  expect(copied.holds(copyOf("Shoes"))).toEqual({ "Goes with": [copyOf("Socks").id] });
  expect(setup.views).toMatchObject([
    {
      name: "Table",
      filters: [{ property: bagThen!.id, test: "is", value: blueThen }],
      sorts: [{ property: bagThen!.id, down: true }],
      widths: { title: 200, [bagThen!.id]: 100 },
    },
  ]);
  expect(everyTemplateOf(copies, list.id, setup)!.title).toBe("Spare part");

  // A link and a View in the text show the copy; what is elsewhere stays.
  const text = await docOf(trip);
  expect(pagesLinkedIn(text).toSorted()).toEqual([elsewhere.id, list.id].toSorted());
  expect(viewsIn(text)).toEqual([
    {
      ...inText,
      database: list.id,
      by: bagThen!.id,
      folded: [blueThen, "none"],
      shown: [bagThen!.id],
      more: [{ ...inText.more[0], shown: [bagThen!.id] }],
      filters: [{ property: bagThen!.id, test: "is", value: blueThen }],
      widths: { title: 200, [bagThen!.id]: 100 },
    },
  ]);
  // All of it is a Page like others now, but the Template of the Database in it.
  expect(
    outsideTemplates([trip, ...copies])
      .map(({ title }) => title)
      .toSorted(),
  ).toEqual(["", "Packing", "Shoes", "Socks"]);
});

test("what a row's Template holds of itself and of what is in it is the row's own", async () => {
  const { tasks, bug } = await errands();
  const steps = await create({ ...within(bug), title: "Steps" });
  const plan = await create({ ...within(bug), title: "Plan", database: true });
  const after = await add(tasks, "After", "pages");
  const of = await add(plan, "Of", "pages");
  const { client } = loom;
  await client.database.changeProperty({ databaseId: plan.id, propertyId: of.id, single: true });
  await fill(bug, { [after.id]: [steps.id, bug.id] });
  await create({ ...within(plan), title: "First", values: { [of.id]: [bug.id] } });
  await write(bug, lineOf(linkTo(bug.id), linkTo(steps.id)));

  const row = await create({ ...within(tasks), from: bug.id });
  const copies = await inside(row);
  const copyOf = (title: string) => copies.find((page) => page.title === title)!;
  const { After: links } = await holds(row);
  expect([...(links as string[])].toSorted()).toEqual([copyOf("Steps").id, row.id].toSorted());
  expect(await holds(copyOf("First"))).toMatchObject({ Of: [row.id] });
  expect(pagesLinkedIn(await docOf(row)).toSorted()).toEqual(
    [row.id, copyOf("Steps").id].toSorted(),
  );
});

test("a row made in a View on “this Page” has the Template's links as its own, and that Page beside them", async () => {
  const { tasks, bug } = await errands();
  const { client } = loom;
  const about = await add(tasks, "About", "pages");
  const steps = await create({ ...within(bug), title: "Steps" });
  const gone = await create({ ...directly(), title: "Gone" });
  const here = await create({ ...directly(), title: "The garden" });
  await fill(bug, { [about.id]: [steps.id, bug.id, gone.id] });
  await client.page.remove({ pageId: gone.id });

  // As the window has it, which knows what the Template holds.
  const madeIn = async (page: Page) => {
    const window = await DatabaseWindow.open(loom, tasks.id);
    const filters = [{ property: about.id, test: "this-page" as const }];
    const [view, held] = [{ match: "all" as const, filters }, window.values(bug.id)];
    const values = valuesOverTemplate(window.setup!, view, "2026-12-29", held, page);
    return create({ ...within(tasks), from: bug.id, values });
  };
  const row = await madeIn(here);
  const [copy] = await inside(row);
  expect(copy!.title).toBe("Steps");
  expect(await holds(row)).toMatchObject({ About: [copy!.id, row.id, gone.id, here.id] });

  // One that a later limit leaves out of any new row is left out here too.
  await fill(bug, { [about.id]: [here.id] });
  await client.page.remove({ pageId: row.id });
  const plans = await newDatabase("Plans");
  await client.database.changeProperty({
    databaseId: tasks.id,
    propertyId: about.id,
    linksTo: plans.id,
  });
  const plan = await create({ ...within(plans), title: "Plan" });
  expect(await holds(await madeIn(plan))).toMatchObject({ About: [plan.id] });
});

test("a Page in the Trash isn't filled from a Template", async () => {
  const { client } = loom;
  const visit = await create({ ...directly(), title: "Visit", template: true });
  await write(visit, "What grows there");
  const page = await create({ ...directly(), title: "The old orchard" });
  await client.page.remove({ pageId: page.id });
  await expect(client.page.startFrom({ pageId: page.id, template: visit.id })).rejects.toThrow(
    "This Page is in the Trash. Restore it first.",
  );
  await client.trash.restore({ id: page.id });
  expect(await saysOf(page)).toBe("");
});

test("only what is in a Template links to what is in it", async () => {
  const { client } = loom;
  const { tasks, bug } = await errands();
  const about = await add(tasks, "About", "pages");
  const steps = await create({ ...within(bug), title: "Steps" });
  const visit = await create({ ...directly(), title: "Visit", template: true });
  const row = await create({ ...within(tasks), title: "Fence" });

  const refused = "This Page is in a Template. Only what is in the same one can link to it.";
  for (const link of [bug, steps, visit]) {
    const values = { [about.id]: [link.id] };
    await expect(create({ ...within(tasks), values })).rejects.toThrow(refused);
    await expect(fill(row, values)).rejects.toThrow(refused);
  }
  expect(rowsIn(await pages(), tasks).map(({ id }) => id)).toEqual([row.id]);
  await expect(fill(bug, { [about.id]: [visit.id] })).rejects.toThrow(refused);
  await fill(bug, { [about.id]: [steps.id, row.id] });

  // A row that links to what became a Template's keeps that link, and gets no other.
  const note = await create({ ...directly(), title: "Note" });
  await fill(row, { [about.id]: [note.id] });
  await client.page.move({ pageId: note.id, to: { in: within(bug) } });
  await fill(row, { [about.id]: [note.id, tasks.id] });
  expect(await holds(row)).toMatchObject({ About: [note.id, tasks.id] });
});

test("a row saved as a Template leaves its Status and its days, and a Database in it its rows", async () => {
  const { tasks, status, size, due, small } = await errands();
  const done = status.options!.find(({ part }) => part === "done")!.id;
  const row = await create({
    ...within(tasks),
    title: "Paint the fence",
    values: { [status.id]: done, [size.id]: small, [due.id]: "2027-01-05" },
  });
  await write(row, "Buy paint.");
  const colours = await create({ ...within(row), title: "Colors", database: true });
  await add(colours, "Code", "text");
  await create({ ...within(colours), title: "Red" });
  await newTemplate(colours, "Color");
  await create({ ...within(row), title: "Tools" });

  const template = await loom.client.page.saveAsTemplate({ pageId: row.id });
  expect(template).toMatchObject({ title: "Paint the fence", parentId: tasks.id });
  expect(template.template).toBe(template.id);
  expect(await saysOf(template)).toBe("Buy paint.");
  expect(await holds(template)).toEqual({ Size: small });
  expect((await inside(template)).map(({ title }) => title).toSorted()).toEqual([
    "Color",
    "Colors",
    "Tools",
  ]);
  // The row stays as it was.
  expect(await holds(row)).toEqual({ Status: done, Size: small, Due: "2027-01-05" });
  expect(await inside(row)).toHaveLength(4);

  // Any other Page's Template is its Project's, a Database's too, wherever the Page was.
  const colourTemplate = await loom.client.page.saveAsTemplate({ pageId: colours.id });
  expect(colourTemplate).toMatchObject({ parentId: null, workspaceId: null, database: true });
  expect(rowsIn(await pages(), colourTemplate)).toEqual([]);
  expect((await DatabaseWindow.open(loom, colourTemplate.id)).names).toEqual(["Code"]);
});

describe("the Template for every new row", () => {
  test("is one of the Database's, and gives way to whoever says otherwise", async () => {
    const { tasks, size, due, small, bug } = await errands();
    const other = await newTemplate(tasks, "Chore");
    const { client } = loom;
    const every = (template: string | null) =>
      client.database.setEveryTemplate({ databaseId: tasks.id, template });
    await every(bug.id);
    await every(other.id);
    const { changes } = await every(bug.id);
    expect((await every(bug.id)).changes).toEqual([]);
    const window = await DatabaseWindow.open(loom, tasks.id);
    expect(window.setup!.everyTemplate).toBe(bug.id);

    const row = await create({ ...within(tasks), title: "Fence" });
    expect(await saysOf(row)).toBe("What happens?");
    expect(row.title).toBe("Fence");
    const empty = await create({ ...within(tasks), from: null });
    expect(await saysOf(empty)).toBe("");
    expect(await holds(empty)).not.toHaveProperty("Size");
    const asked = await create({
      ...within(tasks),
      values: { [size.id]: null, [due.id]: "2027-01-05" },
    });
    expect(await saysOf(asked)).toBe("What happens?");
    expect(await holds(asked)).toMatchObject({ Due: "2027-01-05" });
    expect(await holds(asked)).not.toHaveProperty("Size");
    // A new Template isn't made from it.
    expect(await saysOf(await newTemplate(tasks, "Idea"))).toBe("");

    // Undo gives back the one before.
    await client.database.takeBack({ changes });
    await vi.waitFor(() => expect(window.setup!.everyTemplate).toBe(other.id));
    await every(null);
    await vi.waitFor(() => expect(window.setup).not.toHaveProperty("everyTemplate"));
    expect(await holds(await create(within(tasks)))).not.toEqual(
      expect.objectContaining({ Size: small }),
    );
  });

  test("goes by the last window that said so, and another one's Undo leaves that", async () => {
    const { tasks, bug } = await errands();
    const chore = await newTemplate(tasks, "Chore");
    const other = await connectClient(server);
    try {
      const every = (from: WsClient, template: string) =>
        from.client.database.setEveryTemplate({ databaseId: tasks.id, template });
      const { changes } = await every(loom, bug.id);
      await every(other, chore.id);
      const { left } = await loom.client.database.takeBack({ changes });
      expect(left).toEqual([{ page: tasks.id, left: [{ what: "every-template" }] }]);
      expect((await DatabaseWindow.open(other, tasks.id)).setup!.everyTemplate).toBe(chore.id);
      expect(await saysOf(await create(within(tasks)))).toBe("");
    } finally {
      other.close();
    }
  });

  test("counts for nothing once it is deleted or elsewhere, and is one again when it is back", async () => {
    const { tasks, bug } = await errands();
    const { client } = loom;
    await client.database.setEveryTemplate({ databaseId: tasks.id, template: bug.id });
    await client.page.remove({ pageId: bug.id });
    expect(await saysOf(await create(within(tasks)))).toBe("");
    await client.trash.restore({ id: bug.id });
    expect(await saysOf(await create(within(tasks)))).toBe("What happens?");
    const others = await newDatabase("Others");
    await client.page.move({ pageId: bug.id, to: { in: within(others) } });
    expect(await saysOf(await create(within(tasks)))).toBe("");

    const refused = "There's no such Template in this Database anymore.";
    const every = (template: string) =>
      client.database.setEveryTemplate({ databaseId: tasks.id, template });
    await client.database.setEveryTemplate({ databaseId: tasks.id, template: null });
    await expect(every(bug.id)).rejects.toThrow(refused);
    await expect(every((await create(within(tasks))).id)).rejects.toThrow(refused);
  });
});

test("a Template holds no Status that nobody gave it, whatever is set up meanwhile", async () => {
  const { tasks, status, bug } = await errands();
  const { client } = loom;
  const row = await create({ ...within(tasks), title: "Fence" });
  expect(await holds(bug)).not.toHaveProperty("Status");
  const inDatabase = { databaseId: tasks.id, propertyId: status.id };
  const { changes } = await client.database.removeProperty(inDatabase);
  await client.database.takeBack({ changes });
  const later = await client.database.addOption({ ...inDatabase, name: "Later", part: "todo" });
  await client.database.takeBack({ changes: later.changes });
  expect(await holds(bug)).not.toHaveProperty("Status");
  expect(await holds(row)).toHaveProperty("Status");
  // It may have one, and be without one again.
  const doing = status.options!.find(({ part }) => part === "doing")!.id;
  await fill(bug, { [status.id]: doing });
  expect(await holds(await create({ ...within(tasks), from: bug.id }))).toMatchObject({
    Status: doing,
  });
  await fill(bug, { [status.id]: null });
  expect(await holds(bug)).not.toHaveProperty("Status");
});

describe("a Template is left out", () => {
  test("of the rows, and of whatever counts or limits them", async () => {
    const { tasks, size, small, bug } = await errands();
    const { client } = loom;
    const row = await create({ ...within(tasks), title: "Fence", values: { [size.id]: small } });
    expect(rowsIn(await pages(), tasks).map(({ id }) => id)).toEqual([row.id]);

    // How many rows a value had, and how many a deleted Property still has.
    const removed = await client.database.removeOption({
      databaseId: tasks.id,
      propertyId: size.id,
      optionId: small,
    });
    expect(removed.rows).toBe(1);
    // The Template lost it all the same, and has it again too.
    expect(await holds(bug)).toEqual({});
    await client.database.takeBack({ changes: removed.changes });
    expect(await holds(bug)).toEqual({ Size: small });
    await client.database.removeProperty({ databaseId: tasks.id, propertyId: size.id });
    const trash = await now<{ id: string; values?: number }[]>(await client.trash.list());
    expect(trash.find(({ id }) => id === size.id)).toMatchObject({ values: 1 });

    // What another type would lose is asked for the rows' sake only, but nothing is lost.
    const cost = await add(tasks, "Cost", "text");
    await fill(bug, { [cost.id]: "a lot" });
    const asked = await client.database.changeType({
      databaseId: tasks.id,
      propertyId: cost.id,
      type: "number",
      emptying: 0,
    });
    expect(asked).toMatchObject({ asks: null, kept: expect.any(String) as string });

    // A link in a Template is no reason against a limit.
    const plans = await newDatabase("Plans");
    const note = await create({ ...directly(), title: "Note" });
    const plan = await add(tasks, "Plan", "pages");
    await fill(bug, { [plan.id]: [note.id] });
    await client.database.changeProperty({
      databaseId: tasks.id,
      propertyId: plan.id,
      linksTo: plans.id,
    });
    expect(await holds(await create({ ...within(tasks), from: bug.id }))).not.toHaveProperty(
      "Plan",
    );
  });

  test("of Search, with all that is in it, but not of the Trash", async () => {
    const tasks = await newDatabase("Garden");
    const template = await newTemplate(tasks, "Quince jelly");
    await write(template, "Boil the quinces.");
    await create({ ...within(template), title: "Quince shopping" });
    const find = () => loom.client.search.find({ text: "quince", projectId: null, recent: [] });
    expect((await find()).results).toEqual([]);
    const row = await create({ ...within(tasks), from: template.id });
    const found = (await find()).results.map(({ id }) => id);
    expect(found).toHaveLength(2);
    expect(found).toContain(row.id);
    // There it is listed like any other thing that was deleted.
    await loom.client.page.remove({ pageId: template.id });
    expect((await find()).inTrash).toEqual([template.id]);
  });
});

test("an empty Page is filled from a Template, and keeps its title and what it holds", async () => {
  const { tasks, due, small, bug } = await errands();
  const { client } = loom;
  await client.page.setIcon({ pageId: bug.id, icon: "🐞" });
  await fill(bug, { [due.id]: "2027-02-01" });
  await create({ ...within(bug), title: "Steps" });
  const row = await create({
    ...within(tasks),
    title: "Fence",
    values: { [due.id]: "2027-01-05" },
  });
  const { changes } = await client.page.startFrom({ pageId: row.id, template: bug.id });
  expect(await pageOf(row.id)).toMatchObject({ title: "Fence", icon: "🐞" });
  expect(await saysOf(row)).toBe("What happens?");
  expect(await holds(row)).toMatchObject({ Size: small, Due: "2027-01-05" });
  expect((await inside(row)).map(({ title }) => title)).toEqual(["Steps"]);
  await expect(client.page.startFrom({ pageId: row.id, template: bug.id })).rejects.toThrow(
    "This Page isn't empty anymore.",
  );
  await client.database.takeBack({ changes });
  expect(await saysOf(row)).toBe("");
  expect(await holds(row)).not.toHaveProperty("Size");

  const lists = await create({ ...directly(), title: "List", database: true, template: true });
  await add(lists, "Shop", "text");
  const page = await create({ ...directly(), title: "Weekend" });
  await client.page.startFrom({ pageId: page.id, template: lists.id });
  expect(await pageOf(page.id)).toMatchObject({ title: "Weekend", database: true });
  expect((await DatabaseWindow.open(loom, page.id)).names).toEqual(["Shop"]);
});

/** A Page that became a Database from a Template, and the way back. */
async function becameDatabase() {
  const { client } = loom;
  const lists = await create({ ...directly(), title: "List", database: true, template: true });
  const shop = await add(lists, "Shop", "choice");
  const market = await option(lists, shop.id, "Market");
  const price = await add(lists, "Price", "number");
  await client.database.addProperty({
    databaseId: lists.id,
    name: "Twice",
    type: "formula",
    formula: `{property:${price.id}}*2`,
  });
  const [view] = (await setupOf(lists)).views;
  await client.database.changeView({
    databaseId: lists.id,
    viewId: view!.id,
    layout: "board",
    by: shop.id,
    filters: [{ property: shop.id, test: "is", value: market }],
  });
  await create({ ...within(lists), title: "Bread", values: { [shop.id]: market } });
  const page = await create({ ...directly(), title: "Weekend" });
  const { changes } = await client.page.startFrom({ pageId: page.id, template: lists.id });
  return { page, undo: () => client.database.takeBack({ changes }) };
}
const stays = (page: Page) => [{ page: page.id, left: [{ what: "database" }] }];

describe("a Page that became a Database from a Template", () => {
  test("is an empty Page again after Undo, with the Pages that came along", async () => {
    const { page, undo } = await becameDatabase();
    expect(await pageOf(page.id)).toMatchObject({ database: true });
    expect(await undo()).toMatchObject({ left: [] });
    expect(await pageOf(page.id)).toMatchObject({ title: "Weekend", database: false });
    expect((await inside(page)).map(({ title }) => title)).toEqual(["Bread"]);
    await write(page, "Nothing planned.");
  });

  test("stays one, whole, once anyone set it up further or gave a row a value", async () => {
    const { client } = loom;
    const renamed = await becameDatabase();
    const [shop, price] = (await setupOf(renamed.page)).properties;
    await client.database.changeProperty({
      databaseId: renamed.page.id,
      propertyId: shop!.id,
      name: "Where",
    });
    expect((await renamed.undo()).left).toEqual(stays(renamed.page));
    expect(await propertyNames(renamed.page)).toEqual(["Where", "Price", "Twice"]);
    expect(price!.name).toBe("Price");

    const filled = await becameDatabase();
    const [bread] = await inside(filled.page);
    await fill(bread!, { [(await setupOf(filled.page)).properties[1]!.id]: 3 });
    expect((await filled.undo()).left).toEqual(stays(filled.page));
    expect(await holds(bread!)).toMatchObject({ Price: 3 });

    const more = await becameDatabase();
    await newTemplate(more.page, "Loaf");
    expect((await more.undo()).left).toEqual(stays(more.page));
    expect(await propertyNames(more.page)).toEqual(["Shop", "Price", "Twice"]);
  });

  test("stays one where a Formula elsewhere reads it by now", async () => {
    const { page, undo } = await becameDatabase();
    const { client } = loom;
    const price = (await setupOf(page)).properties[1]!;
    const trips = await newDatabase("Trips");
    const buys = await add(trips, "Buys", "pages");
    await client.database.changeProperty({
      databaseId: trips.id,
      propertyId: buys.id,
      linksTo: page.id,
    });
    await client.database.addProperty({
      databaseId: trips.id,
      name: "Total",
      type: "formula",
      formula: `SUM({property:${buys.id}}.{property:${price.id}})`,
    });
    expect((await undo()).left).toEqual(stays(page));
    expect(await propertyNames(page)).toEqual(["Shop", "Price", "Twice"]);
  });
});

test("a copied Database's Formulas read its own Properties, and one that broke stays so", async () => {
  const { client } = loom;
  const costs = await create({ ...directly(), title: "Costs", database: true, template: true });
  const databaseId = costs.id;
  const [price, tax] = [await add(costs, "Price", "number"), await add(costs, "Tax", "number")];
  const formula = (name: string, reads: string) =>
    client.database.addProperty({ databaseId, name, type: "formula", formula: reads });
  await formula("Twice", `{property:${price.id}}*2`);
  await formula("With tax", `{property:${tax.id}}+1`);
  await client.database.removeProperty({ databaseId, propertyId: tax.id });

  const filled = await create({ ...directly(), title: "Trip" });
  await client.page.startFrom({ pageId: filled.id, template: costs.id });
  for (const page of [await create({ ...directly(), title: "House", from: costs.id }), filled]) {
    const { properties } = (await DatabaseWindow.open(loom, page.id)).setup!;
    expect(properties.map(({ name }) => name)).toEqual(["Price", "Twice", "With tax"]);
    const formulas = formulasAmong([{ id: page.id, name: "", properties }]);
    const [own, twice, withTax] = properties.map(({ id }) => id);
    expect(own).not.toBe(price.id);
    expect(formulas.of(twice!).formula?.reads.properties).toEqual([own]);
    expect(formulas.of(withTax!)).toMatchObject({ line: "[#REF!]+1", problem: {} });
  }
});

test("copied Databases that link to each other are read by each other's Formulas alone", async () => {
  const { client } = loom;
  const kit = await create({ ...directly(), title: "Trip kit", template: true });
  const [trips, costs] = [
    await create({ ...within(kit), title: "Trips", database: true }),
    await create({ ...within(kit), title: "Costs", database: true }),
  ];
  const [amount, trip] = [await add(costs, "Amount", "number"), await add(costs, "Trip", "pages")];
  await client.database.changeProperty({
    databaseId: costs.id,
    propertyId: trip.id,
    linksTo: trips.id,
  });
  const total = `SUM({linked:${trip.id}}.{property:${amount.id}})`;
  await client.database.addProperty({
    databaseId: trips.id,
    name: "Total",
    type: "formula",
    formula: total,
  });
  const alps = await create({ ...within(trips), title: "Alps" });
  const train = await create({ ...within(costs), title: "Train" });
  await fill(train, { [amount.id]: 80, [trip.id]: [alps.id] });

  const made = await create({ ...directly(), title: "Summer", from: kit.id });
  const copies = await inside(made);
  const idOf = (title: string) => copies.find((page) => page.title === title)!.id;
  const list = await DatabaseList.open(loom);
  const { formula, line: words } = list.formula(idOf("Trips"), "Total");
  expect(words).toBe("SUM([Costs].[Amount])");
  expect(formula!.reads.properties.toSorted()).toEqual(
    ["Amount", "Trip"].map((name) => list.property(idOf("Costs"), name).id).toSorted(),
  );
  expect(list.property(idOf("Costs"), "Trip").linksTo).toBe(idOf("Trips"));
});

test("a Database with Templates stays one, and a Template without its Database is the Project's", async () => {
  const { client } = loom;
  const page = await create({ ...directly(), title: "Books" });
  const { changes } = await client.database.make({ pageId: page.id });
  const template = await newTemplate(page, "Novel");
  const { left } = await client.database.takeBack({ changes });
  expect(left).toEqual([{ page: page.id, left: [{ what: "database" }] }]);

  await client.page.remove({ pageId: template.id });
  await client.page.remove({ pageId: page.id });
  await client.trash.restore({ id: template.id });
  expect(await pageOf(template.id)).toMatchObject({ parentId: null, template: template.id });
});

describe("Loom's own Templates", () => {
  test("each makes an ordinary Database, by its name and icon, in any Project", async () => {
    const garden = (await loom.client.project.add({ name: "Garden" })).id;
    const place = { projectId: garden, workspaceId: null, parentId: null };
    const made = [];
    for (const database of ["tasks", "daily-notes", "reading-list"] as const) {
      made.push(await create({ ...place, database }));
    }
    expect(made).toMatchObject([
      { title: "Tasks", icon: "📋", database: true, projectId: garden },
      { title: "Daily notes", icon: "🌤️", database: true, projectId: garden },
      { title: "Reading list", icon: "📖", database: true, projectId: garden },
    ]);
    // None is a Page: there is nothing to find, to open or to edit.
    expect((await pages()).filter((page) => page.projectId === garden)).toHaveLength(3);
    expect(templatesOf(await pages(), { projectId: garden })).toEqual([]);
  });

  test("what one made belongs to the person, and the next is as Loom has it", async () => {
    const first = await create({ ...directly(), title: "Repairs", database: "tasks" });
    expect(first).toMatchObject({ title: "Repairs", icon: "📋" });
    const [status, due] = (await setupOf(first)).properties;
    await loom.client.database.changeProperty({
      databaseId: first.id,
      propertyId: due!.id,
      name: "Until",
    });
    await loom.client.database.addOption({
      databaseId: first.id,
      propertyId: status!.id,
      name: "Blocked",
      part: "doing",
    });
    const second = await create({ ...directly(), database: "tasks" });
    expect(await propertyNames(first)).toEqual(["Status", "Until"]);
    expect(await propertyNames(second)).toEqual(["Status", "Due"]);
    expect((await setupOf(second)).properties[0]!.options).toHaveLength(3);
    // Its rows are Tasks from the start.
    const row = await create({ ...within(second), title: "Fix the tap" });
    expect(await holds(row)).toMatchObject({
      Status: (await setupOf(second)).properties[0]!.options![0]!.id,
    });
  });

  test("one can be a Template of the person's own, which they do change", async () => {
    const own = await create({ ...directly(), database: "reading-list", template: true });
    expect(own.template).toBe(own.id);
    await add(own, "Pages", "number");
    const made = await create({ ...directly(), title: "2027", from: own.id });
    expect(await propertyNames(made)).toEqual(["Shelf", "Author", "Finished", "Pages"]);
  });
});
