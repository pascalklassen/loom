// Formulas over the wire: the server keeps only a line that works, by the ids of what
// it names, whoever gives it and whichever way back leads to it. What each row gives is
// worked out by whoever looks, so no value of it is ever sent.

import type { DatabaseSetup, LeftAlone, Page, PropertyType, StoredValue } from "@loom/contract";
import { formulasAmong, workedOut } from "@loom/databases";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { DatabaseWindow } from "../testing/database-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";
import { momentAt } from "../today.ts";

let clock = new Date(2026, 6, 15, 9).getTime();
/** Long enough that what comes next is another sitting. */
const later = (hours = 1) => server.setClock(new Date((clock += hours * 60 * 60_000)));
let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
beforeAll(async () => {
  server = await spawnServer([], { clock: new Date(clock) });
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "Yard" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

/** A Database with these Properties and a row, open in a window of its own. */
async function parts(...properties: [name: string, type: PropertyType][]) {
  const { client } = loom;
  const place = { projectId, workspaceId: null, parentId: null };
  const page = await client.page.create({ ...place, title: "Parts", database: true });
  const databaseId = page.id;
  const ids: Record<string, string> = {};
  for (const [name, type] of properties) {
    const { property } = await client.database.addProperty({ databaseId, name, type });
    ids[name] = property.id;
  }
  const window = await DatabaseWindow.open(loom, databaseId);
  const formulas = (setup: DatabaseSetup) =>
    formulasAmong([{ id: databaseId, name: "Parts", properties: setup.properties }]);
  /** A line as the window sends it: read with the names of now. */
  const stored = (line: string, property?: string) => {
    const read = formulas(window.setup!).read(line, { database: databaseId, property });
    if (!read.formula) throw new Error(read.problem.message);
    return read.formula.stored;
  };
  return {
    page,
    databaseId,
    window,
    ids,
    stored,
    line: (name: string, setup = window.setup!) =>
      formulas(setup).of(setup.properties.find((each) => each.name === name)!.id),
    formula: async (name: string, line: string) => {
      const added = await client.database.addProperty({
        databaseId,
        name,
        type: "formula",
        formula: stored(line),
      });
      ids[name] = added.property.id;
      await vi.waitFor(() => expect(window.names).toContain(name));
      return added;
    },
    change: (name: string, to: object) =>
      client.database.changeProperty({ databaseId, propertyId: ids[name]!, ...to }),
    type: (name: string, type: PropertyType, emptying = 0) =>
      client.database.changeType({ databaseId, propertyId: ids[name]!, type, emptying }),
    remove: (name: string) =>
      client.database.removeProperty({ databaseId, propertyId: ids[name]! }),
    back: async (changes: number[]): Promise<LeftAlone[]> =>
      (await client.database.takeBack({ changes })).left.flatMap(({ left }) => left),
  };
}

test("A Formula is kept by ids, follows a new name, and no row holds a value for it", async () => {
  const { page, window, ids, formula, change, line } = await parts(
    ["Price", "number"],
    ["Amount", "number"],
  );
  const { property } = await formula("Total", "[price] * [Amount]");
  expect(property.formula).toBe(`{property:${ids["Price"]}} * {property:${ids["Amount"]}}`);
  await change("Price", { name: "Cost" });
  await vi.waitFor(() => expect(line("Total").line).toBe("[Cost] * [Amount]"));

  const row = await loom.client.page.create({
    projectId,
    workspaceId: null,
    parentId: page.id,
    title: "Mast",
    values: { [ids["Price"]!]: 4, [ids["Amount"]!]: 3 },
  });
  const setting = loom.client.database.setValues({
    rows: [{ page: row.id, values: { [ids["Total"]!]: 12 } }],
  });
  await expect(setting).rejects.toThrow("Loom works out what a Formula gives.");
  await vi.waitFor(() => expect(window.holds(row)).toEqual({ Cost: 4, Amount: 3 }));
  await change("Total", { look: "euro", decimals: 2 });
  await vi.waitFor(() =>
    expect(window.setup!.properties.at(-1)).toMatchObject({ look: "euro", decimals: 2 }),
  );
});

test("Only a line that works is taken, with what is wrong with any other", async () => {
  const { databaseId, ids, formula, change, stored, line } = await parts(["Price", "number"]);
  const add = (type: PropertyType, given?: string) =>
    loom.client.database.addProperty({
      databaseId,
      name: "It",
      type,
      ...(given === undefined ? {} : { formula: given }),
    });
  await expect(add("formula")).rejects.toThrow("Nothing is written yet.");
  await expect(add("formula", "{property:nothing}*2")).rejects.toThrow(/deleted for good/);
  await expect(add("formula", `${"1+".repeat(5000)}1`)).rejects.toThrow(/can have up to 8\.192/);
  await expect(add("text", "1+1")).rejects.toThrow("Only a Formula has a line.");
  await expect(change("Price", { formula: "1+1" })).rejects.toThrow("Only a Formula has a line.");

  await formula("Total", "[Price]*2");
  await formula("More", "[Total]+1");
  // The window's own words name the Properties in the loop; the server says the same.
  expect(() => stored("[More]*2", ids["Total"])).toThrow(/Total.*More|More.*Total/);
  await expect(change("Total", { formula: `{property:${ids["More"]}}*2` })).rejects.toThrow(
    /Total.*More|More.*Total/,
  );
  expect(line("Total").line).toBe("[Price]*2");
});

test("A Formula stays one, and nothing else becomes one", async () => {
  const { formula, type } = await parts(["Price", "number"]);
  await formula("Total", "[Price]*2");
  const why = "A Formula can't become another type, nor the other way around.";
  await expect(type("Total", "number")).rejects.toThrow(why);
  await expect(type("Price", "formula")).rejects.toThrow(why);
});

test("A View sorts by what it gives, and asks only what its kind can be asked", async () => {
  const { databaseId, window, ids, formula } = await parts(["Price", "number"], ["For", "pages"]);
  await formula("Dear", "[Price]>100");
  await formula("Links", "[For]");
  const viewId = window.setup!.views[0]!.id;
  const change = (to: object) => loom.client.database.changeView({ databaseId, viewId, ...to });
  const property = ids["Dear"]!;
  await change({ filters: [{ property, test: "ticked" }], sorts: [{ property, down: true }] });
  await expect(change({ filters: [{ property, test: "empty" }] })).rejects.toThrow(
    "That can't be asked of Dear.",
  );
  await expect(change({ sorts: [{ property: ids["Links"]!, down: true }] })).rejects.toThrow(
    "Rows can't be sorted by Links",
  );
});

test("A Choice that becomes a Text leaves its values' names in the lines, and its Undo their ids", async () => {
  const { databaseId, ids, formula, type, line, back, window } = await parts(["Size", "choice"]);
  const { client } = loom;
  const option = { databaseId, propertyId: ids["Size"]!, name: "Large" };
  await client.database.addOption(option);
  await vi.waitFor(() => expect(window.setup!.properties[0]!.options).toHaveLength(1));
  await formula("Big", '[Size]="Large"');
  const kept = window.setup!.properties.at(-1)!.formula;

  const { changes } = await type("Size", "text");
  await vi.waitFor(() => expect(window.setup!.properties[0]!.type).toBe("text"));
  expect(line("Big")).toMatchObject({ line: '[Size]="Large"', formula: { kind: "checkbox" } });
  expect(window.setup!.properties.at(-1)!.formula).not.toBe(kept);

  expect(await back(changes)).toEqual([]);
  await vi.waitFor(() => expect(window.setup!.properties.at(-1)!.formula).toBe(kept));
  expect(line("Big").formula?.kind).toBe("checkbox");
});

test("A row that is in the Trash while a type comes and goes holds what its Formula needs", async () => {
  const { databaseId, ids, formula, type, line, back, window } = await parts(["Size", "choice"]);
  const { client } = loom;
  const { option } = await client.database.addOption({
    databaseId,
    propertyId: ids["Size"]!,
    name: "Large",
  });
  await vi.waitFor(() => expect(window.setup!.properties[0]!.options).toHaveLength(1));
  await formula("Big", '[Size]="Large"');
  const kept = window.setup!.properties.at(-1)!.formula;
  const place = { projectId, workspaceId: null, parentId: databaseId };
  const rows = [];
  for (const title of ["Hull", "Mast", "Keel"]) {
    const row = await client.page.create({ ...place, title });
    await client.database.setValues({
      rows: [{ page: row.id, values: { [ids["Size"]!]: option.id } }],
    });
    rows.push(row);
  }
  const [hull, mast, keel] = rows as [Page, Page, Page];
  /** What the Formula gives for each row that is there. */
  const big = () => {
    const { valuesOf } = workedOut({
      id: databaseId,
      name: "Parts",
      setup: window.setup!,
      others: [],
      valuesOf: (id) => window.values(id),
      pages: () => [],
      momentAt,
      today: "2026-07-15",
    });
    return [hull, mast, keel].map(({ id }) => valuesOf(id)[ids["Big"]!]);
  };
  const works = () => vi.waitFor(() => expect(big()).toEqual([true, true, true]));
  await works();

  // Mast comes back while Size is a Text, Keel once it is a Choice again.
  await client.page.remove({ pageId: mast.id });
  await client.page.remove({ pageId: keel.id });
  const { changes } = await type("Size", "text");
  await vi.waitFor(() => expect(window.setup!.properties[0]!.type).toBe("text"));
  await client.trash.restore({ id: mast.id });
  await vi.waitFor(() => expect(window.holds(mast)).toMatchObject({ Size: "Large" }));
  expect(big().slice(0, 2)).toEqual([true, true]);
  expect(await back(changes)).toEqual([]);
  await client.trash.restore({ id: keel.id });
  await vi.waitFor(() => expect(window.setup!.properties.at(-1)!.formula).toBe(kept));
  await works();
  expect(window.values(keel.id)).toEqual({ [ids["Size"]!]: option.id });
  expect(line("Big").problem).toBeUndefined();
});

test("The type of a Property in the Trash stays with its Undo, and so does the line that goes by it", async () => {
  const { databaseId, ids, formula, type, remove, line, back, window } = await parts([
    "Size",
    "choice",
  ]);
  const { client } = loom;
  await client.database.addOption({ databaseId, propertyId: ids["Size"]!, name: "Large" });
  await vi.waitFor(() => expect(window.setup!.properties[0]!.options).toHaveLength(1));
  await formula("Big", '[Size]="Large"');
  const { changes } = await type("Size", "text");
  await remove("Size");
  const left = await back(changes);
  expect(left).toContainEqual({ what: "type", property: "Size" });
  expect(left).toContainEqual({ what: "formula", property: "Big" });
  await client.trash.restore({ id: ids["Size"]! });
  await vi.waitFor(() => expect(line("Big").formula?.line).toBe('[Size]="Large"'));
});

test("A Property or a value stays while a Formula of someone else's reads it, and is named", async () => {
  const { databaseId, ids, formula, change, stored, remove, line, back, window } = await parts([
    "Size",
    "choice",
  ]);
  const { client } = loom;
  const { option, changes: valueMade } = await client.database.addOption({
    databaseId,
    propertyId: ids["Size"]!,
    name: "Large",
  });
  const price = await client.database.addProperty({ databaseId, name: "Price", type: "number" });
  ids["Price"] = price.property.id;
  await vi.waitFor(() => expect(window.names).toContain("Price"));
  await vi.waitFor(() => expect(window.setup!.properties[0]!.options).toHaveLength(1));
  const cost = await formula("Cost", 'IF([Size]="Large",[Price]*2,[Price])');

  expect(await back(price.changes)).toEqual([{ what: "property", property: "Price" }]);
  expect(await back(valueMade)).toEqual([{ what: "option", property: "Size", option: "Large" }]);
  await vi.waitFor(() => expect(line("Cost").formula?.kind).toBe("number"));
  expect(window.setup!.properties[0]!.options).toMatchObject([{ id: option.id, name: "Large" }]);

  // With the Formula it goes, but for one that someone changed since.
  await formula("Twice", "[Cost]*2");
  expect(await back([...price.changes, ...cost.changes])).toEqual([
    { what: "property", property: "Cost" },
    { what: "property", property: "Price" },
  ]);
  await change("Twice", { formula: stored("1+1") });
  expect(await back([...price.changes, ...cost.changes])).toEqual([]);
  await vi.waitFor(() => expect(window.names).toEqual(["Size", "Twice"]));
  await remove("Twice");
  expect(await back(valueMade)).toEqual([]);
});

test("What it reads may go to the Trash, and the line works again once that is back", async () => {
  const { formula, remove, line, window } = await parts(["Price", "number"]);
  await formula("Total", "[Price]*2");
  const total = await remove("Price");
  await vi.waitFor(() => expect(line("Total").problem?.message).toBe("Price was deleted."));
  expect(line("Total").line).toBe("[Price]*2");
  // Deleted and restored itself, it comes back though it doesn't work.
  const gone = await remove("Total");
  await vi.waitFor(() => expect(window.setup!.properties.at(-1)!.deleted).toBe(true));
  await loom.client.database.takeBack({ changes: gone.changes });
  await loom.client.database.takeBack({ changes: total.changes });
  await vi.waitFor(() => expect(line("Total").formula?.kind).toBe("number"));
});

test("The Undo of a line is refused while it wouldn't work, and says so", async () => {
  const { formula, change, stored, remove, line, back } = await parts(
    ["Price", "number"],
    ["Amount", "number"],
  );
  await formula("Total", "[Price]*2");
  const { changes } = await change("Total", { formula: stored("[Amount]*2") });
  const gone = await remove("Price");
  expect(await back(changes)).toEqual([{ what: "formula", property: "Total" }]);
  await vi.waitFor(() => expect(line("Total").line).toBe("[Amount]*2"));
  expect(await back(gone.changes)).toEqual([]);
  expect(await back(changes)).toEqual([]);
  await vi.waitFor(() => expect(line("Total").line).toBe("[Price]*2"));
});

test("The history says that a line changed, and an old one comes back with what it reads", async () => {
  const { page, window, ids, formula, change, stored, remove, line } = await parts(
    ["Price", "number"],
    ["Amount", "number"],
  );
  const { client } = loom;
  await formula("Total", "[Price]*2");
  const newest = async () => (await client.page.versions({ pageId: page.id }))[0]!;
  const old = await newest();
  await later();
  const next = { formula: stored("[Amount]*3"), look: "euro" };
  await change("Total", next);
  expect((await newest()).did).toEqual(["Changed how Total looks", "Changed the Formula of Total"]);
  await remove("Price");
  await vi.waitFor(() => expect(line("Total").line).toBe("[Amount]*3"));

  const back = await client.page.restore({ pageId: page.id, versionId: old.id });
  expect(back).toMatchObject({ restored: true, left: [] });
  await vi.waitFor(() => expect(line("Total").formula?.line).toBe("[Price]*2"));
  expect(window.setup!.properties.at(-1)!.look).toBeUndefined();

  // One that can't work any more stays as it is, and is named.
  await change("Total", next);
  await remove("Price");
  await client.trash.deleteForGood({ ids: [ids["Price"]!] });
  expect(await client.page.restore({ pageId: page.id, versionId: old.id })).toMatchObject({
    restored: true,
    left: [
      { what: "property", property: "Price" },
      { what: "formula", property: "Total" },
    ],
  });
  expect(line("Total").formula?.line).toBe("[Amount]*3");
});

/** A Database with a Number, a Formula that reads it, and a row for each of `held`. */
async function priced(held: Record<string, number | null>, line = "[Price]*2") {
  const { client } = loom;
  const it = await parts(["Price", "number"], ["Amount", "number"]);
  await it.formula("Total", line);
  const price = it.ids["Price"]!;
  const rows: Record<string, Page> = {};
  for (const [title, value] of Object.entries(held)) {
    rows[title] = await client.page.create({
      projectId,
      workspaceId: null,
      parentId: it.databaseId,
      title,
      ...(value === null ? {} : { values: { [price]: value } }),
    });
  }
  const of = (name: string) => ({ databaseId: it.databaseId, propertyId: it.ids[name]! });
  return {
    ...it,
    rows,
    before: (name = "Total") => client.database.typeBefore(of(name)),
    giveBack: (type: PropertyType, emptying = 0, name = "Price") =>
      client.database.giveTypeBack({ ...of(name), type, emptying }),
    set: (title: string, value: StoredValue | null) =>
      client.database.setValues({
        rows: [{ page: rows[title]!.id, values: { [price]: value } }],
      }),
    prices: () =>
      Object.fromEntries(
        Object.entries(rows).map(([title, row]) => [title, it.window.holds(row)["Price"] ?? null]),
      ),
  };
}

const placeIn = (parentId: string | null) => ({ projectId, workspaceId: null, parentId });

describe("another type of what it reads", () => {
  test("The server knows which one, and gives it back with what its rows held", async () => {
    const it = await priced({ Mast: 4.25, Rope: null, Sail: 12, Oar: 0 });
    expect(await it.before()).toBeNull();
    // A Date has no place for a number, so nothing of them is left.
    const { asks } = await it.type("Price", "date");
    expect(asks).toMatchObject({ values: 3, misfits: 3 });
    await it.type("Price", "date", 3);
    await vi.waitFor(() => expect(it.line("Total").formula).toBeUndefined());
    await it.type("Price", "text");
    expect(await it.before()).toMatchObject({
      property: { id: it.ids["Price"], type: "text" },
      was: "number",
    });

    const { changes, ...given } = await it.giveBack("number");
    expect(given).toEqual({ asks: null, kept: null });
    await vi.waitFor(() => expect(it.line("Total").formula?.kind).toBe("number"));
    expect(it.prices()).toEqual({ Mast: 4.25, Rope: null, Sail: 12, Oar: 0 });
    expect(await it.before()).toBeNull();

    expect(await it.back(changes)).toEqual([]);
    await vi.waitFor(() => expect(it.line("Total").formula).toBeUndefined());
  });

  test("What was given since becomes that type where it can, and is asked for where not", async () => {
    const it = await priced({ Mast: 4, Rope: 7, Sail: 12 });
    await it.type("Price", "text");
    await it.set("Mast", "about 300");
    await it.set("Rope", "8");
    const { asks } = await it.giveBack("number");
    expect(asks).toEqual({ values: 2, misfits: 1, examples: ["about 300"] });
    expect(it.line("Total").formula).toBeUndefined();
    const { kept } = await it.giveBack("number", 1);
    expect(kept).not.toBeNull();
    await vi.waitFor(() => expect(it.prices()).toEqual({ Mast: null, Rope: 8, Sail: 12 }));
  });

  test("Rows in the Trash and moved elsewhere get back what they held too, and lose it with the Undo", async () => {
    const { client } = loom;
    const it = await priced({ Mast: 4.25, Rope: 5.5, Sail: 6.5 });
    const { Rope: rope, Sail: sail } = it.rows as Record<string, Page>;
    const away = async () => {
      await client.page.remove({ pageId: rope!.id });
      await client.page.move({ pageId: sail!.id, to: { in: placeIn(null) } });
    };
    const back = async () => {
      await client.trash.restore({ id: rope!.id });
      await client.page.move({ pageId: sail!.id, to: { in: placeIn(it.databaseId) } });
    };
    await away();
    await it.type("Price", "date", 1);
    const { changes, ...given } = await it.giveBack("number");
    expect(given).toEqual({ asks: null, kept: null });
    await back();
    await vi.waitFor(() => expect(it.prices()).toEqual({ Mast: 4.25, Rope: 5.5, Sail: 6.5 }));

    // Undone while they are away, they hold again what a Date had left of it.
    await away();
    expect(await it.back(changes)).toEqual([]);
    await back();
    await vi.waitFor(() => expect(it.line("Total").formula).toBeUndefined());
    await vi.waitFor(() => expect(it.prices()).toEqual({ Mast: null, Rope: null, Sail: null }));
  });

  test("A Template gets back what it held too, and isn't counted where Loom asks", async () => {
    const { client } = loom;
    const it = await priced({ Mast: 4.25 });
    const price = it.ids["Price"]!;
    const template = async (title: string, value: number) => {
      const place = placeIn(it.databaseId);
      const made = await client.page.create({ ...place, title, template: true });
      await client.database.setValues({ rows: [{ page: made.id, values: { [price]: value } }] });
      return made;
    };
    const spar = await template("New spar", 9.5);
    const line = await template("New line", 3);
    expect((await it.type("Price", "text")).asks).toBeNull();
    await client.database.setValues({ rows: [{ page: line.id, values: { [price]: "a lot" } }] });

    const { asks, kept } = await it.giveBack("number");
    expect(asks).toBeNull();
    // What doesn't fit is in the copy in the Trash.
    expect(kept).not.toBeNull();
    const held = (page: Page) => it.window.holds(page)["Price"] ?? null;
    await vi.waitFor(() => expect([held(spar), held(line)]).toEqual([9.5, null]));
    expect(it.prices()).toEqual({ Mast: 4.25 });
  });

  test("A text comes back as it was written, on another day and where a Date is kept alike", async () => {
    const { client } = loom;
    const it = await parts(["Due", "text"]);
    const due = it.ids["Due"]!;
    const written = {
      Hull: "2027-02-03",
      Mast: "5 Jan",
      Sail: "tomorrow",
      Oar: "28 Dec",
      Keel: "soon",
      Rope: "2027-03-04",
    };
    const rows: Record<string, Page> = {};
    const row = async (title: string, value: string) => {
      const place = placeIn(it.databaseId);
      rows[title] = await client.page.create({ ...place, title, values: { [due]: value } });
    };
    for (const [title, value] of Object.entries(written)) await row(title, value);
    const held = () =>
      Object.fromEntries(
        Object.entries(rows).map(([title, page]) => [title, it.window.holds(page)["Due"] ?? null]),
      );
    await client.page.remove({ pageId: rows["Rope"]!.id });
    await it.type("Due", "date", 1);
    later(9 * 24);
    await client.trash.restore({ id: rows["Rope"]!.id });
    // What was given since becomes a text; what was taken back again wasn't given.
    const give = (title: string, value: string) =>
      client.database.setValues({ rows: [{ page: rows[title]!.id, values: { [due]: value } }] });
    await give("Oar", "2027-06-01");
    const { changes } = await give("Mast", "2027-06-02");
    await it.back(changes);
    await row("New", "2027-06-03");

    const given = await client.database.giveTypeBack({
      databaseId: it.databaseId,
      propertyId: due,
      type: "text",
    });
    expect(given).toMatchObject({ asks: null, kept: null });
    await vi.waitFor(() => expect(it.window.setup!.properties[0]!.type).toBe("text"));
    await vi.waitFor(() =>
      expect(held()).toEqual({ ...written, Oar: "1 Jun 2027", New: "3 Jun 2027" }),
    );
  });

  test("It is named through a Formula that reads the one at fault, and one after the other", async () => {
    const it = await priced({ Mast: 4 }, "[Price]*[Amount]");
    await it.formula("More", "[Total]+1");
    await it.type("Price", "text");
    await it.type("Amount", "text");
    expect(await it.before("More")).toMatchObject({
      property: { id: it.ids["Price"], type: "text" },
      was: "number",
    });
    await it.giveBack("number");
    expect(await it.before("More")).toMatchObject({
      property: { id: it.ids["Amount"], type: "text" },
      was: "number",
    });
    await it.giveBack("number", 0, "Amount");
    await vi.waitFor(() => expect(it.line("More").formula?.kind).toBe("number"));
  });

  test("Another reason has no type to give back", async () => {
    const it = await priced({});
    await it.type("Price", "text");
    await it.giveBack("number");
    await it.remove("Price");
    expect(await it.before()).toBeNull();
    await expect(it.giveBack("checkbox")).rejects.toThrow(/no such Property/i);
    await expect(it.giveBack("text", 0, "Amount")).rejects.toThrow(/doesn't know anymore/);
  });
});

test("An old Version of a row has no value of a Formula", async () => {
  const { databaseId, ids, formula } = await parts(["Price", "number"]);
  await formula("Total", "[Price]*2");
  const { client } = loom;
  const row = await client.page.create({
    projectId,
    workspaceId: null,
    parentId: databaseId,
    title: "Mast",
    values: { [ids["Price"]!]: 4 },
  });
  await later();
  await client.database.setValues({ rows: [{ page: row.id, values: { [ids["Price"]!]: 5 } }] });
  const versions = await client.page.versions({ pageId: row.id });
  expect(versions).toHaveLength(2);
  for (const [index, price] of [5, 4].entries()) {
    const { content } = await client.page.version({
      pageId: row.id,
      versionId: versions[index]!.id,
    });
    expect(content.values).toEqual({ [ids["Price"]!]: price });
  }
});
