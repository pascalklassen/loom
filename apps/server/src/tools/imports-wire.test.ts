// Claude's Import, over the wire: rows of a Database out of a CSV file, from a message or
// from its Worktree, by the rules of the window's (`imports.test.ts` of `@loom/databases`).
// It looks first, nothing is dropped without its saying so, and the turn's Undo takes
// back all of it. What it may not see is tried in find-and-read-wire.test.ts.

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  attachmentUrl,
  maxCsvBytes,
  type DatabaseSetup,
  type LiveEvent,
  type Page,
  type RowValues,
  type WorkspaceSnapshot,
} from "@loom/contract";
import { optionsOf, propertiesOf } from "@loom/databases";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { AgentChat } from "../testing/fake-agent.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { send } from "../testing/send-attachment.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
let chat: AgentChat;
const folders: string[] = [];
beforeAll(async () => {
  folders.push(mkdtempSync(join(tmpdir(), "loom-imports-worktrees-")));
  server = await spawnServer(["--agent", "fake", "--worktree-root", folders[0]!]);
  loom = await connectClient(server);
  const path = await makeRepo("garden");
  folders.push(dirname(path));
  projectId = (await loom.client.project.add({ path, name: "Garden" })).id;
  chat = await AgentChat.start(loom, projectId);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** What a live stream says first. */
async function now<T>(stream: Promise<AsyncIterable<LiveEvent<T, unknown>>>): Promise<T> {
  for await (const event of await stream) if (event.type === "snapshot") return event.data;
  throw new Error("The stream ended");
}
const everyPage = () => now<Page[]>(loom.client.page.list());
const rowsOf = async (databaseId: string) =>
  (await everyPage())
    .filter(({ parentId }) => parentId === databaseId)
    .toSorted((a, b) => a.position - b.position);

/** A Database's rows as a table of words, by the names of its Properties. */
async function table(databaseId: string): Promise<Record<string, unknown>[]> {
  const { setup, rows } = await now<{
    setup: DatabaseSetup;
    rows: { page: string; values: RowValues }[];
  }>(loom.client.database.subscribe({ databaseId }));
  const held = new Map(rows.map(({ page, values }) => [page, values]));
  return (await rowsOf(databaseId)).map(({ id, title }) => ({
    Title: title,
    ...Object.fromEntries(
      propertiesOf(setup).flatMap((property) => {
        const value = held.get(id)?.[property.id];
        if (value === undefined) return [];
        const option = optionsOf(property).find((each) => each.id === value);
        return [[property.name, option?.name ?? value]];
      }),
    ),
  }));
}

/** Sends the chat a file, and answers with its address. */
async function sent(name: string, content: string | Uint8Array, to = chat): Promise<string> {
  const id = await send(server, loom, content);
  await to.say("Put these in", { attachments: [{ id, name }] });
  return attachmentUrl(id, name);
}

/** What the chat answers with at the end: the call to make next. */
const suggested = (text: string) =>
  JSON.parse(text.split("\n").findLast((line) => line.startsWith("{"))!) as Record<string, unknown>;

/** The same call, with the name of its turn, which the Undo in its summary is about. */
async function turnOf(input: Record<string, unknown>) {
  const events = await chat.say(`loom import_csv ${JSON.stringify(input)}`);
  const started = events.find((event) => event.type === "turn-started");
  const result = events.find((event) => event.type === "tool-result");
  expect(result).toMatchObject({ isError: false });
  return { turn: started!.turn!, id: result!.pages![0]!.id };
}

const plants = "Plant;Bed;Height;Planted\nFern;South;1,20;13.03.2026\nOak;North;12,5;\nIvy;South;;";

describe("a file from a message", () => {
  test("is looked at first, and becomes a Database by what that says", async () => {
    const file = await sent("My_plants.csv", plants);
    const before = await everyPage();
    const looked = await chat.calls("import_csv", { file });
    expect(looked).toMatchObject({ isError: false, pages: undefined });
    expect(looked.text).toContain('3 rows under the names in line 1, with ";" between');
    expect(looked.text).toContain("- Bed: “South”, “North”");
    expect(looked.text).toContain("3 rows come in.");
    expect(await everyPage()).toEqual(before);
    const next = suggested(looked.text);
    expect(next).toEqual({
      title: "My plants",
      columns: [
        { column: "Plant", to: "Title" },
        { column: "Bed", to: "Bed", type: "text" },
        { column: "Height", to: "Height", type: "number" },
        { column: "Planted", to: "Planted", type: "date" },
      ],
    });

    const done = await chat.calls("import_csv", { file, ...next });
    expect(done.isError).toBe(false);
    expect(done.text).toMatch(/^3 rows came in\.\n/);
    expect(done.pages).toEqual([
      {
        id: expect.any(String),
        title: "My plants",
        change: {
          type: "imported",
          file: "My_plants.csv",
          rows: 3,
          there: 0,
          emptied: 0,
          leftOut: 0,
          properties: [
            { name: "Bed", type: "text" },
            { name: "Height", type: "number" },
            { name: "Planted", type: "date" },
          ],
          in: "Garden",
        },
      },
    ]);
    const { id } = done.pages![0]!;
    expect(await table(id)).toEqual([
      { Title: "Fern", Bed: "South", Height: 1.2, Planted: "2026-03-13" },
      { Title: "Oak", Bed: "North", Height: 12.5 },
      { Title: "Ivy", Bed: "South" },
    ]);
    // It knows what it made, so it can go on at once.
    const add = [{ name: "Watered", type: "checkbox" }];
    expect((await chat.calls("change_database", { database: id, add })).isError).toBe(false);
  });

  test("fills the Properties that are there, and the same file again adds nothing", async () => {
    const [database] = (
      await chat.calls("create", {
        pages: [
          {
            title: "Beds",
            database: {
              properties: [
                { name: "Height", type: "number" },
                { name: "Where", type: "choice", choices: ["South"] },
              ],
            },
          },
        ],
      })
    ).pages!;
    const { id } = database!;
    const file = await sent("plants.csv", plants);
    const looked = await chat.calls("import_csv", { file, database: id });
    expect(suggested(looked.text).columns).toEqual([
      { column: "Plant", to: "Title" },
      { column: "Height", to: "Height" },
    ]);
    expect(looked.text).toContain("- Bed: “South”, “North” (goes nowhere yet;");
    const asked = {
      file,
      database: id,
      columns: [
        { column: "Plant", to: "title" },
        { column: "Bed", to: "Where" },
        { column: "Height", to: "Height" },
        { column: "Planted", to: "Since", type: "date" },
      ],
    };
    const done = await chat.calls("import_csv", asked);
    expect(done.pages![0]!.change).toMatchObject({
      rows: 3,
      properties: [{ name: "Since", type: "date" }],
    });
    expect((await table(id))[1]).toEqual({ Title: "Oak", Where: "North", Height: 12.5 });
    // What it read of the Database counts on, and so does what this call made.
    const views = [{ name: "South", filters: [{ property: "Where", test: "filled" }] }];
    expect((await chat.calls("change_database", { database: id, views })).isError).toBe(false);

    // The Property it made is there now, and that is what was picked the last time.
    const again = suggested((await chat.calls("import_csv", { file, database: id })).text);
    expect(again.columns).toEqual([
      { column: "Plant", to: "Title" },
      { column: "Bed", to: "Where" },
      { column: "Height", to: "Height" },
      { column: "Planted", to: "Since" },
    ]);
    const nothing = await chat.calls("import_csv", { file, database: id, ...again });
    expect(nothing).toMatchObject({ isError: false, pages: undefined });
    expect(nothing.text).toBe("Nothing was made. All 3 rows are there already.");
    // With more in it, only that comes in; compared by the name, a line that says more of one doesn't.
    const longer = await sent("plants.csv", `${plants.replace("1,20", "1,45")}\nMoss;North;0,1;`);
    const more = await chat.calls("import_csv", {
      file: longer,
      database: id,
      ...again,
      sameBy: ["Plant"],
    });
    expect(more.text).toMatch(/^1 row came in, 3 are there already\.\n/);
    expect((await table(id)).map(({ Title }) => Title)).toEqual(["Moss", "Fern", "Oak", "Ivy"]);
  });
});

test("nothing is made while the file leaves something open, and what doesn't fit is named", async () => {
  const file = await sent(
    "till.csv",
    "What,Amount,Day\nTea,1.234,03/04/2026\nCake,x,04/05/2026\nJam,2.500,tomorrow-ish",
  );
  const before = await everyPage();
  const asked = {
    file,
    title: "Till",
    columns: [
      { column: "What", to: "Title" },
      { column: "Amount", to: "Amount", type: "number", look: "euro" },
      { column: "Day", to: "Day", type: "date" },
    ],
  };
  const open = await chat.calls("import_csv", asked);
  expect(open.isError).toBe(true);
  expect(open.text).toContain("- `numbers`: “1.234”");
  expect(open.text).toContain("- `days`: “03/04/2026”");
  const decided = { ...asked, numbers: "comma", days: "day" };
  const misfits = await chat.calls("import_csv", decided);
  expect(misfits.isError).toBe(true);
  expect(misfits.text).toContain("Nothing was made: 2 values don't fit.");
  expect(misfits.text).toContain("- Line 3, Amount: “x”. This isn't a number.");
  expect(misfits.text).toContain("- Line 4, Day: “tomorrow-ish”. This isn't a day.");
  expect(await everyPage()).toEqual(before);

  const left = await chat.calls("import_csv", { ...decided, misfits: "leave-out" });
  expect(left.text).toMatch(/^1 row came in, 2 are left out\.\n/);
  expect(await table(left.pages![0]!.id)).toEqual([
    { Title: "Tea", Amount: 1234, Day: "2026-04-03" },
  ]);
  const emptied = await chat.calls("import_csv", { ...decided, misfits: "empty" });
  expect(emptied.pages![0]!.change).toMatchObject({ rows: 3, emptied: 2, leftOut: 0 });
});

test("a call that can't be done says why, and makes nothing", async () => {
  const file = await sent("plants.csv", plants);
  const [database, page] = (
    await chat.calls("create", {
      pages: [
        {
          title: "Beds",
          database: {
            properties: [
              { name: "Height", type: "number" },
              { name: "Friends", type: "pages" },
            ],
          },
        },
        { title: "A note" },
      ],
    })
  ).pages!.map(({ id }) => id);
  const before = await everyPage();
  const title = { column: "Plant", to: "Title" };
  for (const [input, why] of [
    [{ database, title: "Beds" }, "are for a new Database"],
    [{ database: page }, "This Page is no Database."],
    [{ database, columns: [{ column: "Tree", to: "Title" }] }, "no such column"],
    [{ database, columns: [{ column: "Bed", to: "Bed" }] }, "no such Property"],
    [{ database, columns: [{ column: "Bed", to: "Friends" }] }, "No column can go to"],
    [{ database, columns: [{ column: "Bed", to: "height", type: "text" }] }, "already"],
    [{ database, columns: [title, title] }, "named twice"],
    [{ database, columns: [title, { column: "Bed", to: "title" }] }, "the same place"],
    [{ database, columns: [title], sameBy: ["Bed"] }, "goes somewhere"],
    [{ database, columns: [{ column: "Bed", to: "Friend", type: "pages" }] }, "Invalid option"],
    [{ in: "Nowhere", columns: [title] }, "no such place"],
  ] as const) {
    const refused = await chat.calls("import_csv", { file, ...input });
    expect(refused).toMatchObject({ isError: true, text: expect.stringContaining(why) });
  }
  const excel = await sent("plants.xlsx", Buffer.from([0x50, 0x4b, 3, 4, 20, 0, 0, 0]));
  for (const [source, why] of [
    [excel, "Save it as CSV first."],
    ["https://example.com/plants.csv", "can't come from a web address"],
    ["plants.csv", "This chat has no Worktree"],
  ] as const) {
    const refused = await chat.calls("import_csv", { file: source });
    expect(refused).toMatchObject({ isError: true, text: expect.stringContaining(why) });
  }
  expect(await everyPage()).toEqual(before);
});

test("a file of its Worktree comes in by its path, and none from outside", async () => {
  const workspace = await loom.client.workspace.create({
    projectId,
    name: "Plant list",
    text: "hello",
  });
  const inside = await AgentChat.inWorkspace(loom, workspace.id);
  const { workspace: opened } = await now<WorkspaceSnapshot>(
    loom.client.workspace.subscribe({ workspaceId: workspace.id }),
  );
  const worktreePath = opened.worktree!.path;
  mkdirSync(join(worktreePath, "data"));
  writeFileSync(join(worktreePath, "data", "plants.csv"), plants);
  writeFileSync(join(worktreePath, "data", "large.csv"), Buffer.alloc(maxCsvBytes + 1, "a"));
  writeFileSync(join(folders[0]!, "outside.csv"), "Secret\nVault");
  symlinkSync(join(folders[0]!, "outside.csv"), join(worktreePath, "data", "linked.csv"));
  const columns = [{ column: "Plant", to: "Title" }];
  const done = await inside.calls("import_csv", { file: "data/plants.csv", columns });
  expect(done.pages![0]).toMatchObject({
    title: "plants",
    change: { in: "Garden › the Workspace “Plant list”" },
  });
  expect(await table(done.pages![0]!.id)).toHaveLength(3);
  for (const [file, why] of [
    [join(folders[0]!, "outside.csv"), "Only a file inside this chat's Worktree"],
    ["data/linked.csv", "Only a file inside this chat's Worktree"],
    ["data/large.csv", "is too large. This takes up to 10 MB."],
    ["data/none.csv", "There's no file"],
  ] as const) {
    const refused = await inside.calls("import_csv", { file });
    expect({ file, ...refused }).toMatchObject({ file, isError: true });
    expect(refused.text).toContain(why);
    expect(refused.text).not.toContain("Vault");
  }
});

const undo = async (turn: string, more: { again?: boolean; pageIds?: string[] } = {}) =>
  loom.client.session.undoTurn({ sessionId: chat.id, turn, again: false, ...more });

test("the titles go by the name their Database gives them", async () => {
  const { id } = (
    await chat.calls("create", { pages: [{ title: "Beds", database: { properties: [] } }] })
  ).pages![0]!;
  await loom.client.database.renameTitle({ databaseId: id, name: "Plant" });
  const file = await sent("plants.csv", "Plant,Bed\nFern,South");
  const { columns } = suggested((await chat.calls("import_csv", { file, database: id })).text);
  expect(columns).toEqual([
    { column: "Plant", to: "Plant" },
    { column: "Bed", to: "Bed", type: "text" },
  ]);
  const taken = [{ column: "Bed", to: "plant", type: "text" }];
  const refused = await chat.calls("import_csv", { file, database: id, columns: taken });
  expect(refused.text).toContain("There is a Property of this name already.");
  await chat.calls("import_csv", { file, database: id, columns });
  expect(await table(id)).toEqual([{ Title: "Fern", Bed: "South" }]);
});

describe("the turn's Undo", () => {
  const columns = [
    { column: "Plant", to: "Title" },
    { column: "Bed", to: "Bed", type: "choice" },
  ];
  test("takes back the rows and the Properties, and does them again", async () => {
    const [made] = (
      await chat.calls("create", { pages: [{ title: "Beds", database: { properties: [] } }] })
    ).pages!;
    const { id } = made!;
    await chat.calls("create", { pages: [{ title: "Rose", in: `/pages/${id}` }] });
    const file = await sent("plants.csv", plants);
    const { turn } = await turnOf({ file, database: id, columns });
    const all = await table(id);
    expect(all).toHaveLength(4);
    // The chat's summary names the Database alone, so its Undo is that of the rows too.
    for (const pageIds of [undefined, [id]]) {
      await undo(turn, pageIds && { pageIds });
      expect(await table(id)).toEqual([{ Title: "Rose" }]);
      await undo(turn, { again: true, ...(pageIds && { pageIds }) });
      expect(await table(id)).toEqual(all);
    }
  });

  test("of a file whose columns are all there is by the Database's name too", async () => {
    const properties = [{ name: "Bed", type: "text" }];
    const { id } = (
      await chat.calls("create", { pages: [{ title: "Beds", database: { properties } }] })
    ).pages![0]!;
    const file = await sent("plants.csv", plants);
    const there = columns.map(({ column, to }) => ({ column, to }));
    const { turn } = await turnOf({ file, database: id, columns: there });
    const [fern] = await rowsOf(id);
    await loom.client.page.update({ pageId: fern!.id, client: "test", title: "Royal fern" });
    const { pages: undone } = await undo(turn, { pageIds: [id] });
    expect(undone.find((page) => page.id === id)).toMatchObject({ undone: true, left: [] });
    expect(undone.find((page) => page.id === fern!.id)?.left).toEqual([{ what: "page" }]);
    expect(await table(id)).toEqual([{ Title: "Royal fern", Bed: "South" }]);
    await undo(turn, { pageIds: [id], again: true });
    expect(await table(id)).toHaveLength(3);
  });

  test("of a Database made of a file puts it into the Trash with its rows", async () => {
    const file = await sent("plants.csv", plants);
    const { turn, id } = await turnOf({ file, columns });
    await undo(turn, { pageIds: [id] });
    expect((await everyPage()).some((page) => page.id === id)).toBe(false);
    await undo(turn, { pageIds: [id], again: true });
    expect(await table(id)).toHaveLength(3);
  });
});
