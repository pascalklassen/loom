// A View of a Database in a Page's text, and Claude, over the wire: it places one,
// changes it and gets the rows it shows. Most of this tries to have it see or point at
// a Database that its Session doesn't see (docs/adr/0007-agents-see-one-project.md).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  type DatabaseSetup,
  type FromPages,
  type LoomToolName,
  type Page,
  viewSettings,
  type ViewBlockSettings,
  type ViewSettings,
} from "@loom/contract";
import { plainView } from "@loom/databases";
import { viewsIn, type ViewAttrs } from "@loom/pages";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { did, refused, turnOf } from "../testing/claude-calls.ts";
import { DatabaseWindow } from "../testing/database-window.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { PageWindow } from "../testing/page-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { lineOf, linkTo, writtenPage, type Block } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000 });

let server: SpawnedServer;
let loom: WsClient;
const windows: PageWindow[] = [];
const folders: string[] = [];
beforeAll(async () => {
  folders.push(mkdtempSync(join(tmpdir(), "loom-views-worktrees-")));
  server = await spawnServer(["--agent", "fake", "--worktree-root", folders[0]!]);
  loom = await connectClient(server);
});
afterAll(async () => {
  for (const window of windows) window.sync.close();
  loom?.close();
  await server?.stop();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

const nowhere = "00000000-0000-4000-8000-000000000000";
const address = ({ id }: Pick<Page, "id">) => `/pages/${id}`;
const picked = (...pages: Pick<Page, "id">[]): FromPages => ({
  mentions: pages.map(({ id }) => ({ pageId: id })),
});

/** The person's window on a Page. */
async function open({ id }: Pick<Page, "id">): Promise<PageWindow> {
  const window = new PageWindow(loom, id);
  windows.push(window);
  await vi.waitFor(() => expect(window.isOpen).toBe(true));
  return window;
}
const viewsOn = async (page: Pick<Page, "id">): Promise<ViewAttrs[]> =>
  viewsIn((await open(page)).state.doc);

/** A View as the web app puts it into a text. */
const viewOf = (database: Pick<Page, "id">, settings: Partial<ViewBlockSettings> = {}): Block => ({
  type: "view",
  attrs: { database: database.id, ...plainView, shown: [], ...settings },
});
const heading = (text: string): Block => ({
  type: "heading",
  attrs: { level: 2 },
  content: [{ type: "text", text }],
});
/** One as Claude writes it. */
const written = (...lines: string[]) => ["```view", ...lines, "```"].join("\n");

const readBy = async (chat: AgentChat, page: Pick<Page, "id">) =>
  (await did(chat, "read", { page: page.id })).text;

const project = async (name: string) => (await loom.client.project.add({ name })).id;

interface Jobs {
  database: Page;
  /** Its rows' ids by their titles. */
  rows: Record<string, string>;
  setup: DatabaseSetup;
  idOf(property: string): string;
  optionOf(property: string, name: string): string;
}
/** A Database of jobs with three rows, one of which links to `spec`. */
async function jobs(projectId: string, title: string, spec: Page): Promise<Jobs> {
  const maker = await AgentChat.start(loom, projectId, "full-access");
  const { pages: made } = await did(maker, "create", {
    pages: [
      {
        title,
        database: {
          properties: [
            { name: "Phase", type: "status" },
            { name: "Berth", type: "choice", choices: ["Northquay", "Southquay"] },
            { name: "Spec", type: "pages" },
          ],
        },
      },
    ],
  });
  const id = made![0]!.id;
  const rows = await did(maker, "create", {
    pages: [
      { title: "Tar the hull", in: id, values: { Berth: "Northquay", Spec: [address(spec)] } },
      { title: "Splice ropes", in: id, values: { Phase: "Done", Berth: "Southquay" } },
      { title: "Paint oars", in: id },
    ],
  });
  const { setup } = await DatabaseWindow.open(loom, id);
  const property = (name: string) => setup!.properties.find((each) => each.name === name)!;
  return {
    database: await pageOf(id),
    rows: Object.fromEntries(rows.pages!.map((row) => [row.title, row.id])),
    setup: setup!,
    idOf: (name) => property(name).id,
    optionOf: (name, option) => property(name).options!.find((each) => each.name === option)!.id,
  };
}
async function allPages(): Promise<Page[]> {
  for await (const event of await loom.client.page.list()) {
    if (event.type === "snapshot") return event.data;
  }
  throw new Error("The list of Pages ended");
}
const pageOf = async (id: string) => (await allPages()).find((page) => page.id === id)!;

/** Everything of a Database that must not be told to a Session that doesn't see it. */
const secrets = /ledger|phase|berth|quay|hull|splice|oars/i;

test("Read gives a Page's text without the rows of its Views, and one section alone", async () => {
  const projectId = await project("Rows left out");
  const spec = await writtenPage(loom, { projectId }, "Hull");
  const { database } = await jobs(projectId, "Jobs", spec);
  const page = await writtenPage(loom, { projectId }, "Plan", [
    heading("Todo"),
    viewOf(database),
    heading("Notes"),
    "Bring tar",
  ]);
  const chat = await AgentChat.start(loom, projectId);
  const read = async (more: object) => (await did(chat, "read", { page: page.id, ...more })).text;
  expect(await read({})).toContain("Splice ropes");

  const alone = await read({ rows: false });
  expect(alone).toContain(`database: ${address(database)}`);
  expect(alone).toContain("Bring tar");
  expect(alone).not.toContain("Splice ropes");

  const notes = await read({ under: "## notes" });
  expect(notes).toContain("## Notes\n\nBring tar");
  expect(notes).not.toMatch(/Todo|Splice/);
  const todo = await read({ under: "Todo" });
  expect(todo).toContain("Splice ropes");
  expect(todo).not.toContain("Bring tar");
  expect(await refused(chat, "read", { page: page.id, under: "Costs" })).toMatch(
    /has that title[^]*- Todo\n- Notes/,
  );

  const setup = (await did(chat, "read", { page: database.id, rows: false })).text;
  expect(setup).toContain("Its rows are left out");
  expect(setup).toContain("Berth");
  expect(setup).not.toContain("Splice ropes");
  expect(await refused(chat, "read", { page: database.id, under: "Todo" })).toContain(
    "no text of its own",
  );
});

test("a refused Edit says which setting of a View was changed", async () => {
  const projectId = await project("Widths");
  const spec = await writtenPage(loom, { projectId }, "Hull");
  const { database } = await jobs(projectId, "Jobs", spec);
  const page = await writtenPage(loom, { projectId }, "Plan", ["Top", viewOf(database)]);
  const chat = await AgentChat.start(loom, projectId);
  const view = /```view[^]*?```/.exec(await readBy(chat, page))![0];

  const window = await open(page);
  window.eraseBlock("view");
  window.insert(viewOf(database, { widths: { title: 321 } }));
  await vi.waitFor(async () => expect((await viewsOn(page))[0]?.widths).toEqual({ title: 321 }));
  const edit = (old: string) => ({ edits: [{ page: page.id, passages: [{ old, new: "Gone" }] }] });
  const why = await refused(chat, "edit", edit(view));
  expect(why).toContain("This passage was changed since you read it");
  expect(why).toContain('+ widths: {"Title":321}');
  // It knows the View with that now.
  await did(chat, "edit", edit(view.replace(/\n```$/, '\nwidths: {"Title":321}\n```')));
  expect(await viewsOn(page)).toEqual([]);
});

describe("a View Claude sees the Database of", () => {
  let projectId: string;
  let plan: Page;
  let own: Jobs;
  let chat: AgentChat;
  let count = 0;
  beforeEach(async () => {
    count += 1;
    projectId = await project(`Yard ${count}`);
    plan = await writtenPage(loom, { projectId }, "Plan", ["What there is to do"]);
    own = await jobs(projectId, "Jobs", plan);
    chat = await AgentChat.start(loom, projectId, "full-access");
  }, 30_000);

  test("is placed and changed with Edit, and Read gives the rows it shows", async () => {
    await did(chat, "read", { page: plan.id });
    const placed = written(
      `database: ${address(own.database)}`,
      'layout: "board"',
      'columnsFrom: "Phase"',
      'filters: [{"property":"Spec","test":"this-page"}]',
      'shown: ["Berth"]',
    );
    await did(chat, "edit", { edits: [{ page: plan.id, passages: [{ new: placed }] }] });
    const [view] = await viewsOn(plan);
    expect(view).toMatchObject({
      database: own.database.id,
      layout: "board",
      by: own.idOf("Phase"),
      filters: [{ property: own.idOf("Spec"), test: "this-page" }],
      shown: [own.idOf("Berth")],
    });

    const read = await did(chat, "read", { page: plan.id });
    expect(read.text).toContain(placed);
    expect(read.text).toContain(`of [Jobs](${address(own.database)}), shows 1 row now.`);
    expect(read.text).toMatch(/\| Title \| Phase \| Berth \|/);
    expect(read.text).toContain("Tar the hull");
    expect(read.text).not.toContain("Splice ropes");

    // One line of it changes one setting.
    await did(chat, "edit", {
      edits: [
        {
          page: plan.id,
          passages: [
            {
              old: 'filters: [{"property":"Spec","test":"this-page"}]',
              new: 'filters: [{"property":"Berth","test":"is","value":"southquay"}]',
            },
          ],
        },
      ],
    });
    expect((await viewsOn(plan))[0]).toEqual({
      ...view,
      filters: [
        {
          property: own.idOf("Berth"),
          test: "is",
          value: own.optionOf("Berth", "Southquay"),
        },
      ],
    });
    const after = await did(chat, "read", { page: plan.id });
    expect(after.text).toContain("| [Splice ropes](");

    // Two conditions that count as one line read as they were written.
    const either =
      'filters: [{"match":"any","filters":[{"property":"Berth","test":"is","value":"Southquay"},{"property":"Spec","test":"this-page"}]}]';
    await did(chat, "edit", {
      edits: [
        {
          page: plan.id,
          passages: [
            { old: 'filters: [{"property":"Berth","test":"is","value":"Southquay"}]', new: either },
          ],
        },
      ],
    });
    const both = await did(chat, "read", { page: plan.id });
    expect(both.text).toContain(either);
    expect(both.text).toContain("shows 2 rows now.");
    // Of the View's rows it is none; as a Task that links to the Page it is named still.
    expect(after.text).not.toContain("| [Tar the hull](");
  });

  test("has its groups, their totals and a number in the text, and Read works them out", async () => {
    await did(chat, "read", { page: own.database.id });
    await did(chat, "change_database", {
      database: own.database.id,
      add: [{ name: "Hours", type: "number" }],
    });
    await did(chat, "read", { page: own.rows["Tar the hull"] });
    await did(chat, "edit", {
      edits: [{ page: own.rows["Tar the hull"], values: { Hours: 3 } }],
    });
    await did(chat, "read", { page: plan.id });
    const placed = written(
      `database: ${address(own.database)}`,
      'layout: "table"',
      'groups: {"property":"Berth"}',
      'totals: [{"property":"Title","total":"count"},{"property":"Hours","total":"sum"}]',
      'folded: ["Southquay",null]',
      'filters: [{"property":"Hours","test":"exactly","number":3},{"property":"Hours","test":"empty"}]',
      'match: "any"',
      'colours: [{"property":"Hours","test":"more-than","number":2,"colour":"amber"}]',
      'shown: ["Hours"]',
    );
    await did(chat, "edit", { edits: [{ page: plan.id, passages: [{ new: placed }] }] });
    const [view] = await viewsOn(plan);
    expect(view).toMatchObject({
      groups: { property: own.idOf("Berth") },
      folded: [own.optionOf("Berth", "Southquay"), "none"],
      filters: [{ test: "exactly", value: 3 }, { test: "empty" }],
    });
    const { text } = await did(chat, "read", { page: plan.id });
    for (const line of placed.split("\n").slice(1, -1)) expect(text).toContain(line);
    expect(text).toContain("Totals: Count 3, Sum of Hours 3");
    expect(text).toContain("Northquay: 1 row, Count 1, Sum of Hours 3");

    await did(chat, "edit", {
      edits: [
        {
          page: plan.id,
          passages: [
            { old: 'folded: ["Southquay",null]', new: "folded: []" },
            { old: 'groups: {"property":"Berth"}', new: "groups: null" },
          ],
        },
      ],
    });
    const [without] = await viewsOn(plan);
    expect(without).toMatchObject({ groups: null, totals: view!.totals });
  });

  test("is figures, which Read says without a table of rows", async () => {
    await did(chat, "read", { page: plan.id });
    const placed = written(
      `database: ${address(own.database)}`,
      'layout: "figures"',
      'totals: [{"property":"Berth","total":"filled"},{"property":"Title","total":"count","label":"In the yard"}]',
      "shown: []",
    );
    await did(chat, "edit", { edits: [{ page: plan.id, passages: [{ new: placed }] }] });
    expect((await viewsOn(plan)).at(-1)).toMatchObject({
      layout: "figures",
      totals: [{ property: own.idOf("Berth"), total: "filled" }, { property: "title" }],
    });
    const { text } = await did(chat, "read", { page: plan.id });
    for (const line of placed.split("\n").slice(1, -1)) expect(text).toContain(line);
    const told = text.slice(text.indexOf("(The View"));
    expect(told).toContain("adds up 3 rows now");
    expect(told).toContain("Totals: Filled in of Berth 2, Count, called “In the yard” 3");
    expect(told).not.toContain("| --- |");
  });

  test("is a dashboard of its Database's own Views, by their names", async () => {
    await did(chat, "read", { page: plan.id });
    const placed = written(
      `database: ${address(own.database)}`,
      'layout: "dashboard"',
      'tiles: [{"view":"Table","wide":true}]',
      "shown: []",
    );
    await did(chat, "edit", { edits: [{ page: plan.id, passages: [{ new: placed }] }] });
    expect((await viewsOn(plan)).at(-1)).toMatchObject({
      layout: "dashboard",
      tiles: [{ wide: true }],
    });
    const { text } = await did(chat, "read", { page: plan.id });
    for (const line of placed.split("\n").slice(1, -1)) expect(text).toContain(line);
  });

  test("is a chart, which Read says as its numbers", async () => {
    await did(chat, "read", { page: plan.id });
    const placed = written(
      `database: ${address(own.database)}`,
      'layout: "chart"',
      'groups: {"property":"Berth"}',
      'chart: {"kind":"parts","running":false}',
      "shown: []",
    );
    await did(chat, "edit", { edits: [{ page: plan.id, passages: [{ new: placed }] }] });
    expect((await viewsOn(plan)).at(-1)).toMatchObject({
      layout: "chart",
      groups: { property: own.idOf("Berth") },
      chart: { kind: "parts", running: false },
    });
    const { text } = await did(chat, "read", { page: plan.id });
    for (const line of placed.split("\n").slice(1, -1)) expect(text).toContain(line);
    const told = text.slice(text.indexOf("(The View"));
    expect(told).toContain("adds up 3 rows now");
    expect(told).toContain("Northquay: Count 1 (33%)");
    expect(told).not.toContain("| --- |");
  });

  test("has further Views as tabs, each with lines of its own", async () => {
    await did(chat, "read", { page: plan.id });
    const placed = written(
      `database: ${address(own.database)}`,
      'name: "Everything"',
      'layout: "table"',
      'shown: ["Berth"]',
      'tab: "South"',
      'layout: "table"',
      'filters: [{"property":"Berth","test":"is","value":"Southquay"}]',
      'shown: ["Phase"]',
    );
    await did(chat, "edit", { edits: [{ page: plan.id, passages: [{ new: placed }] }] });
    const south = {
      property: own.idOf("Berth"),
      test: "is",
      value: own.optionOf("Berth", "Southquay"),
    };
    const [block] = await viewsOn(plan);
    expect(block).toMatchObject({
      name: "Everything",
      filters: [],
      shown: [own.idOf("Berth")],
      more: [{ name: "South", filters: [south], shown: [own.idOf("Phase")] }],
    });
    const { text } = await did(chat, "read", { page: plan.id });
    expect(text).toContain(placed);
    // The rows of the one that shows first, and of the other how many there are.
    expect(text).toMatch(/The View in the text, of \[Jobs\]\S+, shows 3 rows now/);
    expect(text).toMatch(/its tab “South”, of \[Jobs\]\S+, shows 1 row now\. It stands behind/);

    // A line of one of them leaves the other as it is.
    await did(chat, "edit", {
      edits: [
        {
          page: plan.id,
          passages: [{ old: 'tab: "South"', new: 'tab: South, by hand\nmatch: "any"' }],
        },
      ],
    });
    expect((await viewsOn(plan))[0]).toEqual({
      ...block,
      more: [{ ...block!.more[0], name: "South, by hand", match: "any" }],
    });
    const twice = written(`database: ${address(own.database)}`, "name: One", "tab: one");
    expect(await refused(chat, "create", { pages: [{ title: "New", text: twice }] })).toContain(
      "can't both be called “one”",
    );
  });

  test("hides the line over its rows, which stays through another change", async () => {
    await did(chat, "read", { page: plan.id });
    const placed = written(
      `database: ${address(own.database)}`,
      "hidesControls: true",
      'layout: "table"',
      'shown: ["Berth"]',
    );
    await did(chat, "edit", { edits: [{ page: plan.id, passages: [{ new: placed }] }] });
    const [block] = await viewsOn(plan);
    expect(block).toMatchObject({ hidesControls: true, shown: [own.idOf("Berth")] });
    expect(await readBy(chat, plan)).toContain(placed);

    const edit = (old: string, by: string) => ({
      edits: [{ page: plan.id, passages: [{ old, new: by }] }],
    });
    await did(chat, "edit", edit('shown: ["Berth"]', 'shown: ["Phase"]'));
    expect(await viewsOn(plan)).toEqual([{ ...block, shown: [own.idOf("Phase")] }]);
    expect(await refused(chat, "edit", edit("hidesControls: true", "hidesControls: 1"))).toContain(
      "`hidesControls` is true or false.",
    );
    await did(chat, "edit", edit("hidesControls: true\n", ""));
    expect((await viewsOn(plan))[0]).toMatchObject({ hidesControls: false });
  });

  test("goes by what a Formula gives, and shows it", async () => {
    await did(chat, "read", { page: own.database.id });
    await did(chat, "change_database", {
      database: own.database.id,
      add: [{ name: "Long", type: "formula", formula: "LEN([Title])" }],
    });
    await did(chat, "read", { page: plan.id });
    const placed = written(
      `database: ${address(own.database)}`,
      'filters: [{"property":"Long","test":"filled"}]',
      'sorts: [{"property":"Long"}]',
      'shown: ["Long"]',
    );
    await did(chat, "edit", { edits: [{ page: plan.id, passages: [{ new: placed }] }] });
    const { text } = await did(chat, "read", { page: plan.id });
    expect(text).toContain('filters: [{"property":"Long","test":"filled"}]');
    expect(text).toMatch(/Paint oars\]\S+ \| 10 \|\n.*\| 12 \|\n.*\| 12 \|/);
  });

  test("tells Claude enough of a row to change it", async () => {
    const page = await writtenPage(loom, { projectId }, "Today", [
      viewOf(own.database, { shown: [own.idOf("Berth")] }),
    ]);
    await did(chat, "read", { page: page.id });
    await did(chat, "edit", {
      edits: [{ page: own.rows["Tar the hull"], values: { Berth: "Southquay" } }],
    });
    expect((await did(chat, "read", { page: page.id })).text).not.toContain("Northquay");
  });

  test("is refused when it asks for what isn't there, and only in a text is there a “this Page”", async () => {
    const make = (...lines: string[]) =>
      refused(chat, "create", {
        pages: [{ title: "New", text: written(`database: ${address(own.database)}`, ...lines) }],
      });
    expect(await make('sorts: [{"property":"Color"}]')).toContain("no such Property");
    expect(await make('colour: "red"')).toContain("Each line of a View");
    expect(await make("filters: nothing")).toContain("`filters` needs a value as JSON");
    expect(await make("layout: ?")).toContain('expected one of "table"|"list"|"board"');
    expect(await make('filters: [{"property":"State","tset":"is"}]')).toContain(
      "[0]: There is no parameter `tset` here. It takes: property, test, value, part, number, words, day.",
    );
    expect(await make('filters: [{"property":"Phase","test":"this-page"}]')).toContain(
      "A Status is asked",
    );
    expect(
      await refused(chat, "create", {
        pages: [{ title: "New", text: written(`database: ${address(plan)}`) }],
      }),
    ).toContain("no Database");
    expect(
      await refused(chat, "create", { pages: [{ title: "New", text: written("const a = 1") }] }),
    ).toContain("View of a Database");
    await refused(chat, "change_database", {
      database: own.database.id,
      views: [{ name: "Mine", filters: [{ property: "Spec", test: "this-page" }] }],
    });
    expect((await allPages()).filter(({ title }) => title === "New")).toEqual([]);
  });

  test("is undone and done again with its turn, setting by setting", async () => {
    const page = await writtenPage(loom, { projectId }, "Board", [viewOf(own.database)]);
    const [before] = await viewsOn(page);
    await did(chat, "read", { page: page.id });
    const { turn } = await turnOf(chat, [
      "edit",
      {
        edits: [{ page: page.id, passages: [{ old: 'layout: "table"', new: 'layout: "board"' }] }],
      },
    ]);
    expect((await viewsOn(page))[0]).toMatchObject({ layout: "board" });
    await loom.client.session.undoTurn({ sessionId: chat.id, turn, again: false });
    expect(await viewsOn(page)).toEqual([before]);
    await loom.client.session.undoTurn({ sessionId: chat.id, turn, again: true });
    expect((await viewsOn(page))[0]).toMatchObject({ layout: "board" });
  });

  test("shows no row of a Database in the Trash, and them again after a restore", async () => {
    const page = await writtenPage(loom, { projectId }, "Board", [viewOf(own.database)]);
    await loom.client.page.remove({ pageId: own.database.id });
    const without = await did(chat, "read", { page: page.id });
    expect(without.text).toContain("this chat sees no such Database");
    expect(without.text).not.toMatch(secrets);
    await loom.client.trash.restore({ id: own.database.id });
    expect((await did(chat, "read", { page: page.id })).text).toContain("Tar the hull");
  });
});

/** Without when it changed, and the name of the mark no Page can end: they differ each time. */
const plain = (text: string) =>
  text.replace(/last changed \S+/, "").replaceAll(/page-content-[\da-f]+/g, "page-content");
const withoutIds = (text: string, ...ids: string[]) =>
  ids.reduce((all, id) => all.replaceAll(id, nowhere), text);

describe("a View of a Database in another Project", () => {
  let projectId: string;
  let elsewhere: string;
  /** Another Project's Page that holds the Database. */
  let harbour: Page;
  let hidden: Jobs;
  let settings: Partial<ViewSettings>;
  let chat: AgentChat;
  let count = 0;
  beforeEach(async () => {
    count += 1;
    elsewhere = await project(`Island ${count}`);
    projectId = await project(`Mainland ${count}`);
    harbour = await writtenPage(loom, { projectId: elsewhere }, "Harbour");
    hidden = await jobs(elsewhere, "Harbour ledger", harbour);
    await loom.client.page.move({
      pageId: hidden.database.id,
      to: { in: { projectId: elsewhere, workspaceId: null, parentId: harbour.id } },
    });
    // Everything a View can hold of its Database.
    settings = {
      layout: "board",
      by: hidden.idOf("Berth"),
      folded: [hidden.optionOf("Berth", "Southquay")],
      filters: [
        { property: hidden.idOf("Phase"), test: "not", value: "done" },
        {
          property: hidden.idOf("Berth"),
          test: "is",
          value: hidden.optionOf("Berth", "Northquay"),
        },
      ],
      sorts: [{ property: hidden.idOf("Phase"), down: true }],
      shown: [hidden.idOf("Berth"), hidden.idOf("Spec")],
      widths: { [hidden.idOf("Berth")]: 200 },
      wrapped: [hidden.idOf("Berth")],
    };
    chat = await AgentChat.start(loom, projectId, "full-access");
  }, 30_000);

  const reads = (page: Pick<Page, "id">, by = chat) => readBy(by, page);
  /** Read tells nothing of it, and says of it what it says of a Database that never was. */
  async function expectNothingOf(page: Page): Promise<void> {
    const text = await reads(page);
    expect(text).toContain("this chat sees no such Database");
    expect(text).not.toMatch(secrets);
    const { content } = (await open(page)).state.doc.toJSON() as { content: Block[] };
    const blocks = content.map((block) =>
      block.type === "view" ? { ...block, attrs: { ...block.attrs, database: nowhere } } : block,
    );
    const never = await writtenPage(loom, { projectId }, page.title, blocks);
    expect(plain(withoutIds(text, hidden.database.id, page.id))).toBe(
      plain(withoutIds(await reads(never), never.id)),
    );
    for (const words of ["hull", "Northquay", "ledger", "Phase"]) {
      expect((await did(chat, "find", { words })).pages ?? []).toEqual([]);
    }
  }

  test("tells nothing of it that Read wouldn't say of one that never was, or is deleted", async () => {
    const page = await writtenPage(loom, { projectId }, "Notes", [
      "Before",
      viewOf(hidden.database, {
        ...settings,
        name: "By Berth",
        more: [{ ...viewSettings.parse(settings), name: "Hull work" }],
      }),
    ]);
    await expectNothingOf(page);
    const seenAsHidden = plain(await reads(page));
    await loom.client.page.remove({ pageId: harbour.id });
    expect(plain(await reads(page))).toBe(seenAsHidden);
    await loom.client.trash.deleteForGood({ ids: [harbour.id] });
    expect(plain(await reads(page))).toBe(seenAsHidden);
  });

  test("shows its rows while a mention shows the Database, and nothing once it doesn't", async () => {
    const page = await writtenPage(loom, { projectId }, "Notes", [
      viewOf(hidden.database, { shown: settings.shown! }),
    ]);
    const other = await AgentChat.start(loom, projectId, "full-access");
    await chat.say("Look at this", picked(harbour));
    const seen = await reads(page);
    expect(seen).toContain("Harbour ledger");
    expect(seen).toContain("Tar the hull");
    expect(seen).toContain('shown: ["Berth","Spec"]');
    // The mention was for that chat alone.
    expect(await reads(page, other)).not.toMatch(secrets);

    await loom.client.page.move({
      pageId: hidden.database.id,
      to: { in: { projectId: elsewhere, workspaceId: null, parentId: null } },
    });
    await expectNothingOf(page);
    // The lines it was given while it saw it are no way back in.
    const edit = (old: string, fresh: string) =>
      refused(chat, "edit", { edits: [{ page: page.id, passages: [{ old, new: fresh }] }] });
    for (const refusal of [
      await edit('shown: ["Berth","Spec"]', 'shown: ["Phase"]'),
      await edit('layout: "table"', 'layout: "board"'),
      await edit("layout", "layouts"),
    ]) {
      expect(refusal).not.toMatch(/ledger|phase|quay|hull|splice|oars/i);
    }
    expect(await viewsOn(page)).toEqual([
      expect.objectContaining({ layout: "table", shown: settings.shown }),
    ]);
  });

  test.for<[string, (id: string, title: string) => string]>([
    ["id", (id) => id],
    ["address", (id) => `/pages/${id}`],
    ["whole address", (id) => `${server.origin}/pages/${id}`],
    ["link", (id, title) => `[${title}](/pages/${id})`],
    ["title", (_id, title) => title],
  ])("can't be placed by its %s, in the words for one that never was", async ([, called]) => {
    const page = await writtenPage(loom, { projectId }, "Notes", ["Before"]);
    await reads(page);
    const before = await allPages();
    const ways = (database: string): [LoomToolName, Record<string, unknown>][] =>
      [
        written(`database: ${database}`),
        written(`database: ${database}`, 'layout: "board"', 'columnsFrom: "Berth"'),
        written(`database: ${database}`, 'filters: [{"property":"Color","test":"empty"}]'),
        `- In a list\n\n  \`\`\`view\n  database: ${database}\n  \`\`\``,
      ].flatMap((text): [LoomToolName, Record<string, unknown>][] => [
        ["create", { pages: [{ title: "Taken", text }] }],
        ["edit", { edits: [{ page: page.id, passages: [{ new: text }] }] }],
        ["edit", { edits: [{ page: page.id, passages: [{ old: "Before", new: text }] }] }],
      ]);
    const { id, title } = hidden.database;
    const missing = ways(called(nowhere, "Nameless book"));
    for (const [index, [tool, input]] of ways(called(id, title)).entries()) {
      const refusal = await refused(chat, tool, input);
      const same = await refused(chat, ...missing[index]!);
      expect(refusal.replaceAll(id, nowhere).replaceAll(title, "Nameless book")).toBe(same);
      expect(refusal.replaceAll(title, "")).not.toMatch(/berth|quay|hull/i);
    }
    expect(await viewsOn(page)).toEqual([]);
    expect(await allPages()).toEqual(before);
  });

  test("isn't made by anything else Claude writes", async () => {
    const { id } = hidden.database;
    const looks = [
      `<div data-view="${id}"></div>`,
      `~~~html\n<div data-view="${id}"></div>\n~~~`,
      `\`\`\`json\n{"type":"view","attrs":{"database":"${id}"}}\n\`\`\``,
      `\`\`\`View\ndatabase: /pages/${id}\n\`\`\``,
      `\`\`\`view code\ndatabase: /pages/${id}\n\`\`\``,
      `\`\`\`js view\ndatabase: /pages/${id}\n\`\`\``,
    ];
    for (const text of looks) {
      const answer = await chat.calls("create", { pages: [{ title: "Looks", text }] });
      if (answer.isError) continue;
      const [made] = answer.pages!;
      expect(await viewsOn(made!)).toEqual([]);
      expect(await reads(made!)).not.toMatch(secrets);
    }
  });

  test("stays as it is through a change beside it, and can't be set up or copied", async () => {
    const page = await writtenPage(loom, { projectId }, "Notes", [
      "Before",
      viewOf(hidden.database, settings),
      "Behind",
    ]);
    const [kept] = await viewsOn(page);
    const text = await reads(page);
    const line = /kept: .*/.exec(text)![0];
    await did(chat, "edit", {
      edits: [
        {
          page: page.id,
          passages: [
            { old: "Before", new: "In front" },
            { old: "Behind", new: "At the end" },
          ],
        },
      ],
    });
    expect(await viewsOn(page)).toEqual([kept]);

    const edit = (old: string, fresh: string) =>
      refused(chat, "edit", { edits: [{ page: page.id, passages: [{ old, new: fresh }] }] });
    for (const refusal of [
      await edit(line, line.replace('"board"', '"table"')),
      await edit(line, 'layout: "table"'),
      await edit(line, ""),
    ]) {
      expect(refusal).toContain("This chat sees no Page at");
      expect(refusal).not.toMatch(secrets);
    }
    // In a Page of its own Claude would have pointed it there itself.
    const whole = written(`database: ${address(hidden.database)}`, line);
    expect(await refused(chat, "create", { pages: [{ title: "Copy", text: whole }] })).toContain(
      "This chat sees no Page at",
    );
    expect(await viewsOn(page)).toEqual([kept]);

    // Nor is there a second one beside it, or one again that the person took out.
    const again = { edits: [{ page: page.id, passages: [{ new: whole }] }] };
    expect(await refused(chat, "edit", again)).toContain("This chat sees no Page at");
    const taken = await writtenPage(loom, { projectId }, "Taken out", [
      "Before",
      viewOf(hidden.database, settings),
    ]);
    await reads(taken);
    const window = await open(taken);
    window.eraseBlock("view");
    await vi.waitFor(async () => expect(await viewsOn(taken)).toEqual([]));
    expect(
      await refused(chat, "edit", { edits: [{ page: taken.id, passages: [{ new: whole }] }] }),
    ).toContain("This chat sees no Page at");
    expect(await viewsOn(taken)).toEqual([]);

    // Taking it out is a change of the text, and that is Claude's to make.
    await did(chat, "read", { page: page.id });
    await did(chat, "edit", { edits: [{ page: page.id, passages: [{ old: whole, new: "" }] }] });
    expect(await viewsOn(page)).toEqual([]);
  });

  test("tells nothing when the person pastes one, or an old Version brings it back", async () => {
    const page = await writtenPage(loom, { projectId }, "Notes", ["Before"]);
    await reads(page);
    const window = await open(page);
    window.insert(viewOf(hidden.database, settings));
    await vi.waitFor(async () => expect(await viewsOn(page)).toHaveLength(1));
    await expectNothingOf(page);

    // Claude takes it out, so that the Version before has it.
    const text = await reads(page);
    const block = /```view[^]*?\n```/.exec(text)![0];
    const { turn } = await turnOf(chat, [
      "edit",
      { edits: [{ page: page.id, passages: [{ old: block, new: "Gone" }] }] },
    ]);
    expect(await reads(page)).not.toContain("View");
    await loom.client.session.undoTurn({ sessionId: chat.id, turn, again: false });
    expect(await viewsOn(page)).toHaveLength(1);
    await expectNothingOf(page);
    await loom.client.session.undoTurn({ sessionId: chat.id, turn, again: true });
    expect(await viewsOn(page)).toHaveLength(0);

    const versions = await loom.client.page.versions({ pageId: page.id });
    let restored = false;
    for (const { id: versionId } of versions) {
      await loom.client.page.restore({ pageId: page.id, versionId });
      if ((await viewsOn(page)).length === 0) continue;
      restored = true;
      await expectNothingOf(page);
      break;
    }
    expect(restored).toBe(true);
  });

  test("placed while a mention showed the Database, tells nothing after Undo and doing it again", async () => {
    await chat.say("Look at this", picked(harbour));
    const { turn, made } = await turnOf(chat, [
      "create",
      {
        pages: [{ title: "Notes", text: written(`database: ${address(hidden.database)}`) }],
      },
    ]);
    const page = await pageOf(made[0]!.id);
    expect(await reads(page)).toContain("Tar the hull");
    await loom.client.session.undoTurn({ sessionId: chat.id, turn, again: false });
    await loom.client.page.move({
      pageId: hidden.database.id,
      to: { in: { projectId: elsewhere, workspaceId: null, parentId: null } },
    });
    await loom.client.session.undoTurn({ sessionId: chat.id, turn, again: true });
    await expectNothingOf(page);
  });
});

describe("a View in the Page of another Project that a Workspace was started from", () => {
  let mainland: string;
  let elsewhere: string;
  let hidden: Jobs;
  let harbour: Page;
  let count = 0;
  beforeAll(async () => {
    const path = await makeRepo("mainland");
    folders.push(dirname(path));
    mainland = (await loom.client.project.add({ path, name: "Mainland" })).id;
  }, 30_000);
  beforeEach(async () => {
    count += 1;
    elsewhere = await project(`Cape ${count}`);
    harbour = await writtenPage(loom, { projectId: elsewhere }, "Harbour");
    hidden = await jobs(elsewhere, "Harbour ledger", harbour);
  }, 30_000);

  const startedFrom = async (page: Page) => {
    const workspace = await loom.client.workspace.create({
      projectId: mainland,
      text: "hello",
      source: { kind: "page", pageId: page.id },
    });
    return AgentChat.inWorkspace(loom, workspace.id);
  };
  const rowsNow = async () => {
    const window = await DatabaseWindow.open(loom, hidden.database.id);
    return Object.values(hidden.rows).map((id) => window.holds({ id }));
  };

  test("gives nothing of a Database that it alone shows, nor one in a Page the Source links to", async () => {
    const view = viewOf(hidden.database, { shown: [hidden.idOf("Berth")] });
    const rules = await writtenPage(loom, { projectId: elsewhere }, "Rules", [view]);
    const spec = await writtenPage(loom, { projectId: elsewhere }, "Spec", [
      view,
      lineOf(linkTo(rules.id)),
    ]);
    const chat = await startedFrom(spec);
    for (const page of [spec, rules]) {
      const text = await readBy(chat, page);
      expect(text).toContain("this chat sees no such Database");
      expect(text).not.toMatch(secrets);
    }
    for (const id of [hidden.database.id, ...Object.values(hidden.rows)]) {
      expect(await refused(chat, "read", { page: id })).toContain("This chat sees no Page at");
    }
    expect(
      await refused(chat, "create", {
        pages: [{ title: "Mine", text: written(`database: ${address(hidden.database)}`) }],
      }),
    ).toContain("This chat sees no Page at");
  });

  test("gives the rows alone that the Source links to, where it links to the Database too", async () => {
    const spec = await writtenPage(loom, { projectId: elsewhere }, "Spec", [
      "First",
      viewOf(hidden.database, { shown: [hidden.idOf("Berth")] }),
      lineOf(linkTo(hidden.database.id)),
    ]);
    const chat = await startedFrom(spec);
    const none = await readBy(chat, spec);
    expect(none).toContain("Harbour ledger");
    expect(none).toContain("shows no rows that this chat sees");
    expect(none).not.toMatch(/hull|splice|oars|quay/i);

    const window = await open(spec);
    window.link(hidden.rows["Tar the hull"]!);
    await vi.waitFor(async () => expect(await readBy(chat, spec)).toContain("| Northquay |"));
    const one = await readBy(chat, spec);
    expect(one).toContain("shows 1 row that this chat sees");
    expect(one).not.toMatch(/splice|oars|southquay/i);

    // The person sees them all, in a View of the chat's own as well.
    const whole = written(`database: ${address(hidden.database)}`);
    const { pages: made } = await did(chat, "create", { pages: [{ title: "Mine", text: whole }] });
    const mine = await readBy(chat, made![0]!);
    expect(mine).toContain("shows 1 row that this chat sees");
    expect(mine).not.toMatch(/splice|oars/i);
  });

  test("says no rows where it goes by a Formula that reads Pages the chat doesn't see", async () => {
    const maker = await AgentChat.start(loom, elsewhere, "full-access");
    const database = hidden.database.id;
    const hull = hidden.rows["Tar the hull"]!;
    await did(maker, "read", { page: database });
    await did(maker, "change_database", {
      database,
      add: [
        { name: "After", type: "pages", linksTo: address(hidden.database) },
        { name: "Cost", type: "number" },
        { name: "Named", type: "formula", formula: "LEN([Title])" },
        { name: "Waits", type: "formula", formula: "SUM([After].[Cost])" },
      ],
    });
    const ropes = hidden.rows["Splice ropes"]!;
    await did(maker, "edit", {
      edits: [
        { page: hull, values: { After: [address({ id: ropes })] } },
        { page: ropes, values: { Cost: 36.25 } },
      ],
    });
    const { setup } = await DatabaseWindow.open(loom, database);
    const idOf = (name: string) => setup!.properties.find((each) => each.name === name)!.id;
    const by = (name: string) =>
      viewOf(hidden.database, {
        filters: [{ property: idOf(name), test: "filled" }],
        shown: [idOf("Named"), idOf("Waits")],
      });
    const linked = lineOf(linkTo(database), linkTo(hull));
    const spec = await writtenPage(loom, { projectId: elsewhere }, "Spec", [
      by("Named"),
      by("Waits"),
      linked,
    ]);
    expect(await readBy(maker, spec)).toMatch(/\| 12 \| 36\.25 \|/);

    const text = await readBy(await startedFrom(spec), spec);
    expect(text).toMatch(/\| 12 \| reads another Project \|/);
    expect(text).toContain("goes by a Formula that reads Pages this chat doesn't see");
    expect(text).not.toMatch(/splice|36\.25/i);
  });

  test("lets nothing be changed of a Database that is there to be read alone", async () => {
    const spec = await writtenPage(loom, { projectId: elsewhere }, "Spec", [
      viewOf(hidden.database, { shown: [hidden.idOf("Berth")] }),
      lineOf(linkTo(hidden.database.id), linkTo(hidden.rows["Tar the hull"]!)),
    ]);
    const chat = await startedFrom(spec);
    const whole = written(`database: ${address(hidden.database)}`);
    const { pages: made } = await did(chat, "create", { pages: [{ title: "Mine", text: whole }] });
    const mine = made![0]!;
    const before = [await viewsOn(spec), await rowsNow(), await allPages()];
    const setup = (await DatabaseWindow.open(loom, hidden.database.id)).setup;
    // It knows the row from the Views, and the Database from Read.
    for (const page of [spec, mine, hidden.database]) await readBy(chat, page);
    const row = hidden.rows["Tar the hull"]!;
    const database = hidden.database.id;
    const ways: [LoomToolName, Record<string, unknown>][] = [
      ["edit", { edits: [{ page: row, values: { Berth: "Southquay" } }] }],
      ["edit", { edits: [{ page: row, title: "Taken" }] }],
      ["create", { pages: [{ title: "Taken", in: database }] }],
      ["move", { moves: [{ page: mine.id, in: database }] }],
      ["delete", { pages: [row] }],
      ["change_database", { database, add: [{ name: "Taken", type: "text" }] }],
      ["change_database", { database, views: [{ name: "Taken", layout: "board" }] }],
      [
        "edit",
        {
          edits: [
            { page: spec.id, passages: [{ old: 'layout: "table"', new: 'layout: "board"' }] },
          ],
        },
      ],
      ["edit", { edits: [{ page: spec.id, passages: [{ new: whole }] }] }],
    ];
    for (const [tool, input] of ways) {
      expect(await refused(chat, tool, input)).toContain("can only read");
    }
    // A View in a Page of its own it sets up, and the Database's stay as they are.
    await did(chat, "edit", {
      edits: [{ page: mine.id, passages: [{ old: 'layout: "table"', new: 'layout: "board"' }] }],
    });
    expect((await viewsOn(mine))[0]).toMatchObject({ layout: "board", by: hidden.idOf("Phase") });
    expect([await viewsOn(spec), await rowsNow()]).toEqual(before.slice(0, 2));
    expect((await DatabaseWindow.open(loom, database)).setup).toEqual(setup);
    const known = (before[2] as Page[]).filter(({ id }) => id !== mine.id);
    expect((await allPages()).filter(({ id }) => id !== mine.id)).toEqual(known);
  });
});
