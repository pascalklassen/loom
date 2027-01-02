// What Claude's Find answers about many rows at once, over the wire: in which order, how
// much they come to, what is open in all Databases, and what was changed since a day.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { dayAt } from "../today.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
const folders: string[] = [];
beforeAll(async () => {
  folders.push(mkdtempSync(join(tmpdir(), "loom-ask-rows-")));
  server = await spawnServer(["--agent", "fake", "--worktree-root", folders[0]!]);
  loom = await connectClient(server);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

async function project(name: string): Promise<string> {
  const path = await makeRepo(name.toLowerCase());
  folders.push(dirname(path));
  return (await loom.client.project.add({ path, name })).id;
}

async function did(chat: AgentChat, tool: Parameters<AgentChat["calls"]>[0], input?: object) {
  const answer = await chat.calls(tool, input as Record<string, unknown>);
  expect(answer.text).not.toBe("");
  expect({ text: answer.text, isError: answer.isError }).toMatchObject({ isError: false });
  return answer;
}
async function refused(chat: AgentChat, input: object): Promise<string> {
  const answer = await chat.calls("find", input as Record<string, unknown>);
  expect(answer.isError).toBe(true);
  return answer.text;
}

/** A Database of costs, and a chat that made it. */
async function costs(name: string) {
  const projectId = await project(name);
  const chat = await AgentChat.start(loom, projectId);
  const made = await did(chat, "create", {
    pages: [
      {
        title: "Costs",
        database: {
          properties: [
            { name: "Amount", type: "number" },
            { name: "Kind", type: "choice", choices: ["Food", "Rent"] },
            { name: "Paid", type: "date" },
            { name: "Shop", type: "text" },
          ],
        },
      },
    ],
  });
  const database = made.pages![0]!.id;
  const row = (title: string, values: object) => ({ title, in: database, values });
  await did(chat, "create", {
    pages: [
      row("Bread", { Amount: 4, Kind: "Food", Paid: "2027-01-03", Shop: "Müller, Old Town" }),
      row("Flat", { Amount: 900, Kind: "Rent", Paid: "2027-01-01" }),
      row("Cheese", { Amount: 11.5, Kind: "Food", Paid: "2027-02-02", Shop: "Market" }),
      row("Gift", {}),
    ],
  });
  const find = async (asked: object) => did(chat, "find", { in: database, ...asked });
  const titles = async (asked: object) => (await find(asked)).pages!.map(({ title }) => title);
  return { projectId, chat, database, find, titles };
}

test("rows come in the order asked for, the empty ones last", async () => {
  const { titles } = await costs("Ledger");
  const byAmount = { property: "Amount", down: true };
  expect(await titles({ sorts: [byAmount] })).toEqual(["Flat", "Cheese", "Bread", "Gift"]);
  expect(await titles({ sorts: [byAmount], where: [{ property: "Kind", is: "Food" }] })).toEqual([
    "Cheese",
    "Bread",
  ]);
  expect(await titles({ sorts: [{ property: "Kind" }, byAmount] })).toEqual([
    "Cheese",
    "Bread",
    "Flat",
    "Gift",
  ]);
  expect(await titles({ sorts: [{ property: "Title" }], words: "food" })).toEqual([
    "Bread",
    "Cheese",
  ]);
});

test("rows are picked by any of the conditions, and by words in a text or the title", async () => {
  const { chat, database, titles } = await costs("Purse");
  const where = [
    { property: "Kind", is: "Rent" },
    { property: "Amount", to: 5 },
  ];
  expect(await titles({ where })).toEqual([]);
  expect(await titles({ where, match: "any" })).toEqual(["Bread", "Flat"]);
  expect(await titles({ where: [{ property: "Shop", words: "muller" }] })).toEqual(["Bread"]);
  expect(await titles({ where: [{ property: "Title", words: "ee" }] })).toEqual(["Cheese"]);
  const no = await refused(chat, { in: database, where: [{ property: "Kind", words: "Foo" }] });
  expect(no).toContain("Ask for its value with `is`");
});

test("rows are added up, all together and group by group", async () => {
  const { chat, database, find } = await costs("Till");
  const totals = [
    { property: "Amount", total: "sum" },
    { property: "Paid", total: "latest" },
  ];
  const all = await find({ totals });
  expect(all).toMatchObject({ pages: [], found: 4 });
  expect(all.text).toMatch(
    /^4 rows\.\n[^]*Totals: Sum of Amount 915\.5, Latest of Paid 2 Feb 2027/,
  );
  const byKind = await find({ totals: [totals[0]!], groups: { property: "Kind" } });
  expect(byKind.text).toContain("Food: 2 rows, Sum of Amount 15.5");
  expect(byKind.text).toContain("Rent: 1 row, Sum of Amount 900");
  const food = { where: [{ property: "Kind", is: "Food" }] };
  const byMonth = await find({ ...food, groups: { property: "Paid", step: "month" } });
  expect(byMonth.text).toMatch(/^2 rows\.\n[^]*2027[^]*: 1 row\n[^]*2027[^]*: 1 row/);
  expect((await find({ words: "market", totals })).text).toContain("Sum of Amount 11.5");

  const wrong = { in: database, totals: [{ property: "Shop", total: "sum" }] };
  expect(await refused(chat, wrong)).toContain("The totals of this are:");
  expect(await refused(chat, { totals })).toContain("`totals` needs `in`");
});

/** A Database of Tasks, due by the Date of this name. */
const list = (title: string, due: string) => ({
  title,
  database: {
    properties: [
      { name: "State", type: "status" },
      { name: due, type: "date" },
    ],
    dueDate: due,
  },
});

test("open Tasks of all Databases come by the day they are due", async () => {
  const projectId = await project("Planner");
  const chat = await AgentChat.start(loom, projectId);
  const made = await did(chat, "create", {
    pages: [list("House", "Until"), list("Work", "Due"), { title: "Notes" }],
  });
  const [house, work] = made.pages!.map(({ id }) => id);
  await did(chat, "create", {
    pages: [
      { title: "Paint", in: house, values: { Until: "2099-03-02" } },
      { title: "Gutter", in: house, values: { Until: "2001-03-02" } },
      { title: "Sweep", in: house, values: { Until: "2099-01-01", State: "Done" } },
      { title: "Report", in: work, values: { Due: "2099-03-01", State: "In progress" } },
      { title: "Someday", in: work },
    ],
  });
  const tasks = async (asked: object, rest = {}) => {
    const found = await did(chat, "find", { tasks: asked, ...rest });
    return { text: found.text, titles: found.pages!.map(({ title }) => title) };
  };
  const all = await tasks({});
  expect(all.titles).toEqual(["Gutter", "Report", "Paint", "Someday"]);
  expect(all.text).toContain("4 open Tasks, the first due first.");
  expect(all.text).toMatch(/Gutter\]\(.*\): To do, due 2001-03-02 \(overdue\), in Planner › House/);
  expect(all.text).toMatch(/Report\]\(.*\): In progress, due 2099-03-01, in Planner › Work/);
  expect((await tasks({ to: "2099-03-01" })).titles).toEqual(["Gutter", "Report"]);
  expect((await tasks({ from: "2099-03-02" })).titles).toEqual(["Paint"]);
  expect((await tasks({}, { in: work })).titles).toEqual(["Report", "Someday"]);
  const both = await refused(chat, { tasks: {}, words: "paint" });
  expect(both).toContain("not with `words`");
});

test("what was changed since a day comes the last one first, with when that was", async () => {
  const projectId = await project("News");
  const chat = await AgentChat.start(loom, projectId);
  const made = await did(chat, "create", { pages: [{ title: "Old" }, { title: "New" }] });
  await did(chat, "edit", { edits: [{ page: made.pages![0]!.id, title: "Older" }] });
  const today = dayAt(Date.now());
  const since = await did(chat, "find", { changedSince: "2001-01-01" });
  expect(since.pages!.map(({ title }) => title)).toEqual(["Older", "New"]);
  expect(since.text).toMatch(
    new RegExp(`Older\\]\\(.*\\), changed ${today} at \\d\\d:\\d\\d, in News`),
  );
  expect(await did(chat, "find", { changedSince: "2099-01-01" })).toMatchObject({ pages: [] });
});

test("one View gives the rows it shows, in its order, with its totals alone", async () => {
  const { projectId, chat, database } = await costs("Wallet");
  const food = { property: "Kind", test: "is", value: "Food" };
  await did(chat, "read", { page: database });
  await did(chat, "change_database", {
    database,
    views: [
      {
        name: "Food",
        filters: [food],
        sorts: [{ property: "Amount", down: true }],
        shown: ["Amount"],
        totals: [{ property: "Amount", total: "sum" }],
      },
      { name: "All by name", sorts: [{ property: "Title" }] },
      {
        name: "Both",
        layout: "dashboard",
        filters: [food],
        tiles: [{ view: "Food" }, { view: "All by name" }],
      },
    ],
  });
  const other = await AgentChat.start(loom, projectId);
  const read = await did(other, "read", { page: database, view: "food" });
  expect(read.text).toMatch(
    /The View “Food”, of .*, shows 2 rows now\.\)\n- Totals: Sum of Amount 15\.5/,
  );
  expect(read.text).toMatch(
    /\| Title \| Amount \|\n.*\n\| \[Cheese\].*\| 11\.5 \|\n\| \[Bread\].*\| 4 \|/,
  );
  expect(read.text).not.toContain("Flat");
  const [, bread] = read.text.match(/\[Bread\]\(\/pages\/([^)]+)\)/)!;
  // It knows what it was told of a row, and no more.
  await did(other, "edit", { edits: [{ page: bread, values: { Amount: 5 } }] });
  const shop = await other.calls("edit", { edits: [{ page: bread, values: { Shop: "Kiosk" } }] });
  expect(shop.isError).toBe(true);

  const both = await did(other, "read", { page: database, view: "Both" });
  expect(both.text).toMatch(/“Both” the View “Food”, of .*shows 2 rows/);
  expect(both.text).toMatch(/“Both” the View “All by name”, of .*shows 2 rows/);
  const none = await other.calls("read", { page: database, view: "Rent" });
  expect(none.text).toContain("- Food\n- All by name\n- Both");
});
