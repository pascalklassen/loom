// Undo and what others need, over the wire: a Property or a value that a Formula of another
// Database or a View in a Page's text goes by stays and is named, unless what needs it goes
// with the same Undo. What one Database's own Views and Formulas need is in
// src/tools/change-views-wire.test.ts and src/databases/formulas-wire.test.ts.

import type { LoomToolName, Page, Property, UndonePage, ViewSettings } from "@loom/contract";
import { plainView } from "@loom/databases";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { turnOf } from "../testing/claude-calls.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { DatabaseList, databaseOf } from "../testing/linked-databases.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { writtenPage, type Block } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let list: DatabaseList;
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"]);
  loom = await connectClient(server);
  list = await DatabaseList.open(loom);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

type Call = [LoomToolName, unknown];
interface Home {
  id: string;
}

const size = { name: "Size", type: "choice", choices: ["Small", "Large"] };

/** Specs, the Tasks that link to them, and a chat that may change both. */
async function yard(name: string) {
  const { client } = loom;
  const { id: projectId } = await client.project.add({ name });
  const specs = await databaseOf(loom, projectId, "Specs", [{ name: "Budget", type: "number" }]);
  const tasks = await databaseOf(loom, projectId, "Tasks", [
    { name: "Spec", type: "pages", linksTo: specs.id, single: true },
    { name: "Stage", type: "choice" },
  ]);
  const chat = await AgentChat.start(loom, projectId, "full-access");
  const take = async (turn: string, again: boolean, pageIds?: string[]) => {
    const asked = { sessionId: chat.id, turn, again, ...(pageIds ? { pageIds } : {}) };
    const { pages } = await client.session.undoTurn(asked);
    return leftIn(pages);
  };
  return {
    projectId,
    specs,
    tasks,
    /** A turn of Claude's with these calls, each Database read first. */
    turn: (...calls: Call[]) =>
      turnOf(chat, ...[specs, tasks].map(({ id }): Call => ["read", { page: id }]), ...calls),
    /** The person's own Formula. */
    formula: async (home: Home, formulaName: string, words: string) => {
      const read = list.read(home.id, words);
      if (!read.formula) throw new Error(read.problem.message);
      return client.database.addProperty({
        databaseId: home.id,
        name: formulaName,
        type: "formula",
        formula: read.formula.stored,
      });
    },
    /** What stays, by the Page's title. */
    undo: (turn: string, ...pages: Home[]) =>
      take(turn, false, pages.length > 0 ? pages.map(({ id }) => id) : undefined),
    redo: (turn: string) => take(turn, true),
  };
}
const leftIn = (pages: readonly UndonePage[]) =>
  Object.fromEntries(pages.flatMap(({ title, left }) => (left.length > 0 ? [[title, left]] : [])));

const change = ({ id }: Home, more: object): Call => ["change_database", { database: id, ...more }];
const has = ({ id }: Home) =>
  list.get(id)!.properties.flatMap(({ name, deleted }) => (deleted ? [] : [name]));
const works = ({ id }: Home, name: string) => list.formula(id, name).formula !== undefined;
/** A Property, once the list has heard of it. */
const heard = ({ id }: Home, name: string): Promise<Property> =>
  vi.waitFor(() => {
    const found = list.property(id, name);
    expect(found).toBeDefined();
    return found;
  });

/** A View as the web app puts it into a text. */
const viewOf = ({ id }: Home, settings: Partial<ViewSettings>): Block => ({
  type: "view",
  attrs: { database: id, ...plainView, shown: [], ...settings },
});

test("what a Formula of another Database reads stays, and is named", async () => {
  const { specs, tasks, turn, formula, undo } = await yard("Slip");
  const { turn: made } = await turn(
    change(tasks, {
      add: [{ name: "Hours", type: "number" }, size, { name: "Sold", type: "checkbox" }],
      change: [{ property: "Stage", choices: [{ name: "Built" }, { name: "Sunk" }] }],
    }),
  );
  await heard(tasks, "Hours");
  await formula(specs, "Spent", "SUM([Tasks].[Hours])");
  await formula(specs, "Built", 'COUNTIF([Tasks].[Stage],"Built")');
  expect(await undo(made)).toEqual({
    Tasks: [
      { what: "option", property: "Stage", option: "Built" },
      { what: "property", property: "Hours" },
    ],
  });
  await vi.waitFor(() => expect(has(tasks)).toEqual(["Spec", "Stage", "Hours"]));
  expect(works(specs, "Spent") && works(specs, "Built")).toBe(true);
  expect(list.property(tasks.id, "Stage").options).toMatchObject([
    { name: "Built", deleted: false },
    { name: "Sunk", deleted: true },
  ]);
});

test("one that a Formula in the Trash reads goes, and so does one taken back by hand", async () => {
  const { specs, tasks, formula } = await yard("Quay");
  const { client } = loom;
  const { changes } = await client.database.addProperty({
    databaseId: tasks.id,
    name: "Hours",
    type: "number",
  });
  await heard(tasks, "Hours");
  const spent = await formula(specs, "Spent", "SUM([Tasks].[Hours])");
  expect((await client.database.takeBack({ changes })).left).toEqual([
    { page: tasks.id, left: [{ what: "property", property: "Hours" }] },
  ]);
  await client.database.removeProperty({ databaseId: specs.id, propertyId: spent.property.id });
  expect((await client.database.takeBack({ changes })).left).toEqual([]);
});

test("with the Formulas of the same turn it goes, wherever those are, and comes back with them", async () => {
  const { specs, tasks, projectId, turn, undo, redo } = await yard("Mole");
  const { client } = loom;
  const { turn: made, made: pages } = await turn(
    change(tasks, { add: [{ name: "Hours", type: "number" }] }),
    change(specs, { add: [{ name: "Spent", type: "formula", formula: "SUM([Tasks].[Hours])" }] }),
    [
      "create",
      {
        pages: [
          {
            title: "Report",
            database: {
              properties: [
                { name: "All", type: "pages", linksTo: `/pages/${tasks.id}` },
                { name: "Total", type: "formula", formula: "SUM([All].[Hours])" },
              ],
            },
          },
        ],
      },
    ],
  );
  const report = pages.find(({ title }) => title === "Report")!;
  await heard(report, "Total");
  expect(await undo(made)).toEqual({});
  await vi.waitFor(() => expect(has(tasks)).not.toContain("Hours"));
  await vi.waitFor(() => expect(has(specs)).toEqual(["Budget"]));
  expect(await redo(made)).toEqual({});
  await vi.waitFor(() => expect(works(specs, "Spent") && works(report, "Total")).toBe(true));

  // A Page of the person's in the new Database keeps that, and with it what it reads.
  const place = { projectId, workspaceId: null, parentId: report.id };
  await client.page.create({ ...place, title: "Mine" });
  expect(await undo(made)).toEqual({
    Report: [{ what: "holds" }],
    Tasks: [{ what: "property", property: "Hours" }],
  });
  await vi.waitFor(() => expect(has(specs)).toEqual(["Budget"]));
  expect(works(report, "Total")).toBe(true);
});

test("a Formula of the turn that someone else reads stays, with what it reads in turn", async () => {
  const { specs, tasks, turn, formula, undo } = await yard("Dock");
  const { turn: made } = await turn(
    change(tasks, { add: [{ name: "Hours", type: "number" }] }),
    change(specs, { add: [{ name: "Spent", type: "formula", formula: "SUM([Tasks].[Hours])" }] }),
  );
  await heard(specs, "Spent");
  await formula(tasks, "Tight", "[Spec].[Spent]>5");
  expect(await undo(made)).toEqual({
    Specs: [{ what: "property", property: "Spent" }],
    Tasks: [{ what: "property", property: "Hours" }],
  });
  await vi.waitFor(() => expect(works(tasks, "Tight")).toBe(true));
});

test("undone in one Database alone, it stays for the Formula the turn wrote in the other", async () => {
  const { specs, tasks, turn, undo } = await yard("Pier");
  const { turn: made } = await turn(
    change(tasks, { add: [{ name: "Hours", type: "number" }] }),
    change(specs, { add: [{ name: "Spent", type: "formula", formula: "SUM([Tasks].[Hours])" }] }),
  );
  await heard(specs, "Spent");
  expect(await undo(made, tasks)).toEqual({ Tasks: [{ what: "property", property: "Hours" }] });
  expect(works(specs, "Spent")).toBe(true);
});

test("what a View in a Page's text asks for stays, and is named", async () => {
  const { tasks, projectId, turn, undo, redo } = await yard("Cove");
  const { client } = loom;
  const { turn: made } = await turn(
    change(tasks, {
      add: [size, { name: "Dry", type: "checkbox" }, { name: "Sold", type: "checkbox" }],
      change: [{ property: "Stage", choices: [{ name: "Built" }] }],
    }),
  );
  const [by, dry] = [await heard(tasks, "Size"), await heard(tasks, "Dry")];
  const stage = list.property(tasks.id, "Stage");
  const board = await writtenPage(loom, { projectId }, "Note", [
    "By size",
    viewOf(tasks, {
      layout: "board",
      by: by.id,
      filters: [{ property: stage.id, test: "is", value: stage.options![0]!.id }],
    }),
  ]);
  const sorted = await writtenPage(loom, { projectId }, "Other", [
    viewOf(tasks, { sorts: [{ property: dry.id, down: true }] }),
  ]);
  expect(await undo(made)).toEqual({
    Tasks: [
      { what: "option", property: "Stage", option: "Built" },
      { what: "property", property: "Size" },
      { what: "property", property: "Dry" },
    ],
  });
  await vi.waitFor(() => expect(has(tasks)).toEqual(["Spec", "Stage", "Size", "Dry"]));
  expect(list.property(tasks.id, "Size").options).toHaveLength(2);

  expect(await redo(made)).toEqual({});
  await client.page.remove({ pageId: sorted.id });
  expect(await undo(made)).toEqual({
    Tasks: [
      { what: "option", property: "Stage", option: "Built" },
      { what: "property", property: "Size" },
    ],
  });
  // Shown alone, it isn't needed.
  await client.page.remove({ pageId: board.id });
  await writtenPage(loom, { projectId }, "Third", [viewOf(tasks, { shown: [by.id] })]);
  await redo(made);
  expect(await undo(made)).toEqual({});
  await vi.waitFor(() => expect(has(tasks)).toEqual(["Spec", "Stage"]));
});

test("with the turn's own Views in texts it goes, and stays for one that stays", async () => {
  const { tasks, projectId, turn, undo, redo } = await yard("Reef");
  const plan: Page = await writtenPage(loom, { projectId }, "Plan", ["What there is"]);
  const view = [
    "```view",
    `database: /pages/${tasks.id}`,
    'layout: "board"',
    'columnsFrom: "Size"',
    "```",
  ];
  const { turn: made } = await turn(
    change(tasks, { add: [size] }),
    ["read", { page: plan.id }],
    ["edit", { edits: [{ page: plan.id, passages: [{ new: view.join("\n") }] }] }],
    ["create", { pages: [{ title: "New note", text: view.join("\n") }] }],
  );
  await heard(tasks, "Size");
  expect(await undo(made)).toEqual({});
  await vi.waitFor(() => expect(has(tasks)).toEqual(["Spec", "Stage"]));
  expect(await redo(made)).toEqual({});
  expect(await undo(made, tasks)).toEqual({ Tasks: [{ what: "property", property: "Size" }] });
});
