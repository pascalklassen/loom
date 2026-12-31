// Views over the wire: one window adds, sets up, orders and deletes them, and another
// shows the same. What Claude does with them is in src/tools/change-views-wire.test.ts.

import { rowsIn, type PropertyType, type View, type ViewCondition } from "@loom/contract";
import { viewsOf } from "@loom/databases";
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
  projectId = (await loom.client.project.add({ name: "Library" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

/** A Database with these Properties, open in a window of its own. */
async function books(...properties: [name: string, type: PropertyType][]) {
  const { client } = loom;
  const place = { projectId, workspaceId: null, parentId: null };
  const page = await client.page.create({ ...place, title: "Books", database: true });
  const databaseId = page.id;
  const ids: Record<string, string> = {};
  for (const [name, type] of properties) {
    const { property } = await client.database.addProperty({ databaseId, name, type });
    ids[name] = property.id;
  }
  const window = await DatabaseWindow.open(loom, databaseId);
  const change = (view: Pick<View, "id">, to: object) =>
    client.database.changeView({ databaseId, viewId: view.id, ...to });
  return {
    page,
    window,
    ids,
    change,
    add: async (name?: string) =>
      (await client.database.addView({ databaseId, ...(name ? { name } : {}) })).view,
    remove: (view: Pick<View, "id">) => client.database.removeView({ databaseId, viewId: view.id }),
    names: () => viewsOf(window.setup!).map(({ name }) => name),
    view: (id: string) => window.setup!.views.find((each) => each.id === id),
  };
}

test("Views are added, renamed, put in order and deleted, and every window has them", async () => {
  const { window, ids, names, add, change, remove, view } = await books(["Author", "text"]);
  const [first] = window.setup!.views as [View];
  // A new one shows all there is.
  const second = await add();
  expect(second).toMatchObject({ name: "Table 2", layout: "table", shown: [ids["Author"]] });
  const third = await add("By author");
  await vi.waitFor(() => expect(names()).toEqual(["Table", "Table 2", "By author"]));

  await change(third, { name: " Authors ", before: first.id });
  await vi.waitFor(() => expect(names()).toEqual(["Authors", "Table", "Table 2"]));
  await expect(change(third, { name: "table" })).rejects.toThrow(
    "There is already a View called “Table”.",
  );
  expect((await change(third, { name: "Authors", before: first.id })).changes).toEqual([]);

  await remove(first);
  await remove(second);
  await vi.waitFor(() => expect(names()).toEqual(["Authors"]));
  await expect(remove(third)).rejects.toThrow("A Database keeps at least one View.");
  await expect(change(first, { name: "Back" })).rejects.toThrow("There's no such View");
  expect(view(third.id)?.name).toBe("Authors");
});

test("a View keeps its filter, sorting, columns and widths, in one act", async () => {
  const { page, window, ids, change, view } = await books(["Author", "text"], ["Read", "checkbox"]);
  const [first] = window.setup!.views as [View];
  const filters: ViewCondition[] = [{ property: ids["Read"]!, test: "unticked" }];
  const settings = {
    match: "any",
    filters,
    sorts: [{ property: ids["Author"]!, down: true }],
    shown: [ids["Read"]!, ids["Author"]!],
    widths: { title: 304, [ids["Author"]!]: 80 },
  };
  const { changes } = await change(first, settings);
  await vi.waitFor(() => expect(view(first.id)).toMatchObject(settings));
  expect(window.deltas).toHaveLength(1);
  // Another window that opens it now.
  expect((await DatabaseWindow.open(loom, page.id)).setup).toEqual(window.setup);

  // What was changed since stays, the rest goes back.
  await change(first, { sorts: [] });
  await loom.client.database.takeBack({ changes });
  await vi.waitFor(() =>
    expect(view(first.id)).toMatchObject({ match: "all", filters: [], sorts: [], widths: {} }),
  );
});

test("two devices that each change another column both count", async () => {
  const { page, window, ids, change, view } = await books(
    ["Author", "text"],
    ["Read", "checkbox"],
    ["Due", "date"],
    ["Copies", "number"],
  );
  const [first] = window.setup!.views as [View];
  await change(first, { shown: Object.values(ids) });
  const phone = await connectClient(server);
  // Neither has heard of what the other one does.
  const both = (mine: object, theirs: object) =>
    Promise.all([
      change(first, { column: mine }),
      phone.client.database.changeView({
        databaseId: page.id,
        viewId: first.id,
        column: theirs as { id: string },
      }),
    ]);
  await both({ id: ids["Author"], width: 176 }, { id: "title", width: 304 });
  await both({ id: ids["Author"], width: null }, { id: ids["Due"], width: 80 });
  await vi.waitFor(() => expect(view(first.id)!.widths).toEqual({ title: 304, [ids["Due"]!]: 80 }));
  await both({ id: ids["Author"], wrapped: true }, { id: "title", wrapped: true });
  await vi.waitFor(() =>
    expect(new Set(view(first.id)!.wrapped)).toEqual(new Set(["title", ids["Author"]])),
  );
  await both({ id: ids["Author"], wrapped: false }, { id: "title", wrapped: true });
  await vi.waitFor(() => expect(view(first.id)!.wrapped).toEqual(["title"]));
  await both({ id: ids["Author"], shown: false }, { id: ids["Read"], shown: false });
  await vi.waitFor(() => expect(view(first.id)!.shown).toEqual([ids["Due"], ids["Copies"]]));
  await both({ id: ids["Author"], shown: true }, { id: ids["Copies"], before: ids["Due"] });
  await vi.waitFor(() =>
    expect(view(first.id)!.shown).toEqual([ids["Copies"], ids["Due"], ids["Author"]]),
  );
  // One that was hidden meanwhile isn't shown again for having been moved, nor in front of nothing.
  await change(first, { column: { id: ids["Read"], before: ids["Copies"] } });
  await change(first, { column: { id: ids["Copies"], before: ids["Read"] } });
  await vi.waitFor(() =>
    expect(view(first.id)!.shown).toEqual([ids["Due"], ids["Author"], ids["Copies"]]),
  );
  phone.close();
});

test("a filter or a sorting that can't be is refused, whoever asks for it", async () => {
  const { window, ids, change } = await books(["Due", "date"], ["Plans", "pages"]);
  const [view] = window.setup!.views as [View];
  const filter = (condition: ViewCondition) => change(view, { filters: [condition] });
  await expect(filter({ property: ids["Due"]!, test: "ticked" })).rejects.toThrow(
    "That can't be asked of Due.",
  );
  await expect(filter({ property: crypto.randomUUID(), test: "empty" })).rejects.toThrow(
    "There's no such Property in this Database anymore.",
  );
  await expect(change(view, { sorts: [{ property: ids["Plans"]!, down: false }] })).rejects.toThrow(
    "Rows can't be sorted by Plans",
  );
  await expect(change(view, { widths: { title: 5 } })).rejects.toThrow("Input validation failed");
});

test("a deleted View comes back as it was, by the Undo of its line", async () => {
  const { window, ids, add, change, remove, view } = await books(["Read", "checkbox"]);
  const second = await add("Unread");
  await change(second, { filters: [{ property: ids["Read"]!, test: "unticked" }] });
  const { changes } = await remove(second);
  await vi.waitFor(() => expect(window.setup!.views).toHaveLength(1));
  await loom.client.database.takeBack({ changes });
  await vi.waitFor(() =>
    expect(view(second.id)).toMatchObject({
      name: "Unread",
      filters: [{ property: ids["Read"]!, test: "unticked" }],
    }),
  );
});

test("a Property that is taken back stays while a View asks for it, and goes with the filter", async () => {
  const { page, window, change, view } = await books();
  const [first] = window.setup!.views as [View];
  const { client } = loom;
  const { property, changes } = await client.database.addProperty({
    databaseId: page.id,
    name: "Read",
    type: "checkbox",
  });
  const filtered = await change(first, { filters: [{ property: property.id, test: "ticked" }] });
  await vi.waitFor(() => expect(view(first.id)!.filters).toHaveLength(1));
  const { left } = await client.database.takeBack({ changes });
  expect(left).toEqual([{ page: page.id, left: [{ what: "property", property: "Read" }] }]);
  const all = [...changes, ...filtered.changes];
  const back = await client.database.takeBack({ changes: all });
  expect(back.left).toEqual([]);
  await vi.waitFor(() => expect(view(first.id)!.filters).toEqual([]));
  expect(window.names).toEqual([]);
  await client.database.takeBack({ changes: back.changes });
  await vi.waitFor(() => expect(view(first.id)!.filters).toHaveLength(1));
});

test("a View is a board, with its columns and those that are folded, in every window", async () => {
  const { page, window, ids, add, change, view } = await books(
    ["Due", "date"],
    ["Shelf", "choice"],
  );
  const [table] = window.setup!.views as [View];
  expect(table).toMatchObject({ layout: "table", by: null, folded: [] });
  const { client } = loom;
  const { option } = await client.database.addOption({
    databaseId: page.id,
    propertyId: ids["Shelf"]!,
    name: "Read",
  });
  // A Status comes before a Choice.
  const { property: status } = await client.database.addProperty({
    databaseId: page.id,
    type: "status",
  });
  const { view: board } = await client.database.addView({ databaseId: page.id, layout: "board" });
  expect(board).toMatchObject({ name: "Board", layout: "board", by: status.id, folded: [] });
  await change(board, { by: ids["Shelf"]!, folded: [option.id, "none"] });
  await vi.waitFor(() =>
    expect(view(board.id)).toMatchObject({ by: ids["Shelf"], folded: [option.id, "none"] }),
  );
  await expect(change(board, { by: ids["Due"]! })).rejects.toThrow(
    "A board's columns come from a Status or a Choice, not from Due.",
  );
  // Without one it is a board all the same, until there is one.
  const plain = await books();
  const none = await loom.client.database.addView({ databaseId: plain.page.id, layout: "board" });
  expect(none.view).toMatchObject({ layout: "board", by: null });
  expect((await add()).layout).toBe("table");
});

test("a View is a calendar by the due date, and keeps a Date that is taken back", async () => {
  const { page, window, ids, change, view } = await books(["Bought", "date"], ["Shelf", "choice"]);
  const { client } = loom;
  const databaseId = page.id;
  const { property: due, changes } = await client.database.addProperty({
    databaseId,
    name: "Back by",
    type: "date",
  });
  await client.database.addProperty({ databaseId, type: "status" });
  const marked = await client.database.setDueDate({ databaseId, propertyId: due.id });
  const { view: calendar } = await client.database.addView({ databaseId, layout: "calendar" });
  expect(calendar).toMatchObject({ name: "Calendar", layout: "calendar", on: due.id });
  await expect(change(calendar, { on: ids["Shelf"]! })).rejects.toThrow(
    "A calendar's days come from a Date, or a Formula that gives one, not from Shelf.",
  );
  const { left } = await client.database.takeBack({ changes: [...changes, ...marked.changes] });
  expect(left).toEqual([{ page: page.id, left: [{ what: "property", property: "Back by" }] }]);
  await change(calendar, { on: ids["Bought"]! });
  await vi.waitFor(() => expect(view(calendar.id)!.on).toBe(ids["Bought"]));
  expect(window.names).toContain("Back by");
  // Without a Date it is a calendar all the same, until there is one.
  const plain = await books();
  const none = await client.database.addView({ databaseId: plain.page.id, layout: "calendar" });
  expect(none.view).toMatchObject({ layout: "calendar", on: null });
});

test("a Property that is taken back stays while a board has its columns from it", async () => {
  const { page, window, change, view } = await books();
  const [first] = window.setup!.views as [View];
  const { client } = loom;
  const { property, changes } = await client.database.addProperty({
    databaseId: page.id,
    type: "choice",
  });
  const board = await change(first, { layout: "board", by: property.id });
  await vi.waitFor(() => expect(view(first.id)!.by).toBe(property.id));
  const { left } = await client.database.takeBack({ changes });
  expect(left).toEqual([{ page: page.id, left: [{ what: "property", property: "Choice" }] }]);
  const back = await client.database.takeBack({ changes: [...changes, ...board.changes] });
  expect(back.left).toEqual([]);
  await vi.waitFor(() => expect(view(first.id)).toMatchObject({ layout: "table", by: null }));
  expect(window.names).toEqual([]);
  await client.database.takeBack({ changes: back.changes });
  await vi.waitFor(() =>
    expect(view(first.id)).toMatchObject({ layout: "board", by: property.id }),
  );
});

test("a View keeps its groups and totals, in every window, while their Property is in the Trash too", async () => {
  const { page, window, ids, change, view } = await books(["Pages", "number"], ["Read", "date"]);
  const [first] = window.setup!.views as [View];
  const { client } = loom;
  const [databaseId, read] = [page.id, ids["Read"]!];
  const set = {
    groups: { property: read, step: "year" },
    totals: [
      { property: ids["Pages"]!, total: "sum" },
      { property: read, total: "latest" },
    ],
    folded: ["2026-01-01"],
  };
  await change(first, set);
  await vi.waitFor(() => expect(view(first.id)).toMatchObject(set));
  await client.database.removeProperty({ databaseId, propertyId: read });
  await vi.waitFor(() => expect(window.setup!.properties[1]!.deleted).toBe(true));
  expect(view(first.id)).toMatchObject(set);
  await client.trash.restore({ id: read });
  expect(view(first.id)).toMatchObject(set);
  await expect(change(first, { groups: { property: ids["Pages"]! } })).rejects.toThrow("Pages");
  await expect(change(first, { totals: [{ property: read, total: "sum" }] })).rejects.toThrow(
    "Read",
  );
});

test("a Property that is taken back stays while a View is grouped by it or totals it", async () => {
  const { page, window, change, view } = await books();
  const [first] = window.setup!.views as [View];
  const { client } = loom;
  const { property, changes } = await client.database.addProperty({
    databaseId: page.id,
    type: "date",
  });
  const totals = [{ property: property.id, total: "latest" }];
  const totalled = await change(first, { totals });
  await vi.waitFor(() => expect(view(first.id)!.totals).toHaveLength(1));
  const { left } = await client.database.takeBack({ changes });
  expect(left).toEqual([{ page: page.id, left: [{ what: "property", property: "Date" }] }]);
  const back = await client.database.takeBack({ changes: [...changes, ...totalled.changes] });
  expect(back.left).toEqual([]);
  await vi.waitFor(() => expect(view(first.id)!.totals).toEqual([]));
});

test("a board has its columns and its cards back once their Property is restored", async () => {
  const { page, window, ids, change, view } = await books(["Shelf", "choice"]);
  const [first] = window.setup!.views as [View];
  const { client } = loom;
  const [databaseId, propertyId] = [page.id, ids["Shelf"]!];
  const { option } = await client.database.addOption({ databaseId, propertyId, name: "Read" });
  const row = await client.page.create({
    projectId,
    workspaceId: null,
    parentId: page.id,
    title: "Dune",
    values: { [propertyId]: option.id },
  });
  await change(first, { layout: "board", by: propertyId, folded: [option.id] });
  await client.database.removeProperty({ databaseId, propertyId });
  await vi.waitFor(() => expect(window.setup!.properties[0]!.deleted).toBe(true));
  // The View names it all the same.
  expect(view(first.id)).toMatchObject({ by: propertyId, folded: [option.id] });
  await client.trash.restore({ id: propertyId });
  await vi.waitFor(() => expect(window.setup!.properties[0]!.deleted).toBe(false));
  expect(view(first.id)).toMatchObject({ by: propertyId, folded: [option.id] });
  await vi.waitFor(() => expect(window.holds(row)).toEqual({ Shelf: option.id }));
});

test("a dropped card gets its value and its place in one act, and one Undo takes both back", async () => {
  const { page, window, ids } = await books(["Shelf", "choice"]);
  const { client } = loom;
  const inside = { projectId, workspaceId: null, parentId: page.id };
  const make = async (title: string) => client.page.create({ ...inside, title });
  const [c, b, a] = [await make("C"), await make("B"), await make("A")];
  const databaseId = page.id;
  const propertyId = ids["Shelf"]!;
  const { option } = await client.database.addOption({ databaseId, propertyId, name: "Read" });
  await vi.waitFor(() => expect(window.setup!.properties[0]!.options).toHaveLength(1));
  const told = window.deltas.length;
  const inOrder = async () => {
    for await (const event of await client.page.list()) {
      if (event.type === "snapshot") return rowsIn(event.data, page).map(({ title }) => title);
    }
    throw new Error("The stream ended");
  };
  const values = { [propertyId]: option.id };
  const { changes } = await client.database.setValues({
    rows: [{ page: a.id, values, to: { beside: c.id, edge: "before" } }],
  });
  await vi.waitFor(() => expect(window.holds(a)).toEqual({ Shelf: option.id }));
  expect(await inOrder()).toEqual(["B", "A", "C"]);
  expect(window.deltas).toHaveLength(told + 1);
  await client.database.takeBack({ changes });
  await vi.waitFor(() => expect(window.holds(a)).toEqual({}));
  expect(await inOrder()).toEqual(["A", "B", "C"]);

  // It is no way out of the Database.
  const elsewhere = await client.page.create({ ...inside, parentId: null, title: "Elsewhere" });
  await expect(
    client.database.setValues({
      rows: [{ page: b.id, values, to: { beside: elsewhere.id, edge: "after" } }],
    }),
  ).rejects.toThrow("beside another one of its own Database");
  expect(window.holds(b)).toEqual({});
});

test("one order by hand for the whole Database", async () => {
  const { page } = await books();
  const { client } = loom;
  const inside = { projectId, workspaceId: null, parentId: page.id };
  const [c, b, a] = [
    await client.page.create({ ...inside, title: "C" }),
    await client.page.create({ ...inside, title: "B" }),
    await client.page.create({ ...inside, title: "A" }),
  ];
  await client.page.move({ pageId: c.id, to: { beside: a.id, edge: "before" } });
  for await (const event of await client.page.list()) {
    if (event.type !== "snapshot") continue;
    expect(rowsIn(event.data, page).map(({ id }) => id)).toEqual([c.id, a.id, b.id]);
    break;
  }
});
