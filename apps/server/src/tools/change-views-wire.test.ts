// Claude, and the Views of a Database, over the wire: it makes, sets up, orders and
// deletes them by name, reads them back, and all of a turn is undone.

import { rowsIn, type LoomToolInput, type Page, type View } from "@loom/contract";
import { viewsOf } from "@loom/databases";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { did, refused, turnOf } from "../testing/claude-calls.ts";
import { DatabaseWindow } from "../testing/database-window.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"]);
  loom = await connectClient(server);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

type Views = LoomToolInput<"change_database">["views"];

/** A chat that made a Database of boats, and a window that has it open. */
async function yard(name: string) {
  const { id: projectId } = await loom.client.project.add({ name });
  const chat = await AgentChat.start(loom, projectId, "full-access");
  const { pages: made } = await did(chat, "create", {
    pages: [
      {
        title: "Boats",
        database: {
          properties: [
            { name: "Wood", type: "choice", choices: ["Oak", "Ash"] },
            { name: "State", type: "status" },
            { name: "Due", type: "date" },
            { name: "Plans", type: "pages" },
          ],
        },
      },
    ],
  });
  const databaseId = made![0]!.id;
  const window = await DatabaseWindow.open(loom, databaseId);
  const idOf = (called: string) =>
    window.setup!.properties.find((each) => each.name === called)!.id;
  const optionOf = (property: string, called: string) =>
    window
      .setup!.properties.find((each) => each.name === property)!
      .options!.find((each) => each.name === called)!.id;
  return {
    chat,
    window,
    databaseId,
    idOf,
    optionOf,
    names: () => viewsOf(window.setup!).map((view) => view.name),
    view: (called: string): View | undefined =>
      window.setup!.views.find((each) => each.name === called),
    call: (views: Views) => ["change_database", { database: databaseId, views }] as const,
    person: (view: Pick<View, "id">, to: object) =>
      loom.client.database.changeView({ databaseId, viewId: view.id, ...to }),
    undo: async (turn: string, again = false) =>
      (await loom.client.session.undoTurn({ sessionId: chat.id, turn, again })).pages,
  };
}

test("Claude makes a View with a filter, a sorting and columns, and reads it back", async () => {
  const { chat, databaseId, window, idOf, optionOf, names, view, call } = await yard("Hull");
  const answer = await did(
    chat,
    ...call([
      {
        name: "By due date",
        before: "Table",
        filters: [
          { property: "State", test: "not", part: "done" },
          { property: "wood", test: "is", value: "oak" },
          { property: "Due", test: "next-7-days" },
        ],
        sorts: [{ property: "Due" }, { property: "Wood", down: true }],
        shown: ["Due", "State"],
        widths: { Title: 300, Due: 120 },
      },
    ]),
  );
  await vi.waitFor(() => expect(names()).toEqual(["By due date", "Table"]));
  expect(view("By due date")).toMatchObject({
    match: "all",
    filters: [
      { property: idOf("State"), test: "not", value: "done" },
      { property: idOf("Wood"), test: "is", value: optionOf("Wood", "Oak") },
      { property: idOf("Due"), test: "next-7-days" },
    ],
    sorts: [
      { property: idOf("Due"), down: false },
      { property: idOf("Wood"), down: true },
    ],
    shown: [idOf("Due"), idOf("State")],
    widths: { title: 300, [idOf("Due")]: 120 },
  });
  expect(answer.pages![0]!.change).toEqual({
    type: "setup",
    did: ["Added the View “By due date”", "Put the Views in order"],
  });
  // One act for each call, so one delta.
  expect(window.deltas).toHaveLength(1);
  const line =
    "By due date: a table; rows where all of these are true: State is not any under Done, Wood is Oak, Due is in the next 7 days; sorted by Due (Earliest first), then Wood (The other way around); shows Due, State; widths Title 300, Due 120";
  expect(answer.text).toContain(line);
  const read = await did(chat, "read", { page: databaseId });
  expect(read.text).toContain(line);
  expect(read.text).toContain(
    "- Table: a table; all rows; in the order by hand; shows Wood, State, Due, Plans",
  );
});

test("Claude groups conditions that count as one, reads them back, and it is undone", async () => {
  const { chat, databaseId, idOf, view, call, undo } = await yard("Stem");
  const views: Views = [
    {
      view: "Table",
      filters: [
        { property: "State", test: "not", part: "done" },
        {
          match: "any",
          filters: [
            { property: "Due", test: "today" },
            { property: "Due", test: "empty" },
          ],
        },
      ],
    },
  ];
  const { turn } = await turnOf(chat, [...call(views)]);
  await vi.waitFor(() =>
    expect(view("Table")!.filters).toEqual([
      { property: idOf("State"), test: "not", value: "done" },
      {
        match: "any",
        filters: [
          { property: idOf("Due"), test: "today" },
          { property: idOf("Due"), test: "empty" },
        ],
      },
    ]),
  );
  const read = await did(chat, "read", { page: databaseId });
  expect(read.text).toContain(
    "rows where all of these are true: State is not any under Done, any of (Due is today, Due is empty)",
  );
  const said = await refused(
    chat,
    ...call([
      {
        view: "Table",
        filters: [{ match: "all", filters: [{ property: "Wood", test: "today" }] }],
      },
    ]),
  );
  expect(said).toContain("A Choice is asked one of: is, not, empty, filled.");
  expect((await undo(turn))[0]!.left).toEqual([]);
  await vi.waitFor(() => expect(view("Table")!.filters).toEqual([]));
});

test("Claude has the words of a table's columns go on in a next line", async () => {
  const { chat, databaseId, idOf, view, call } = await yard("Rigging");
  const answer = await did(chat, ...call([{ view: "Table", wrapped: ["Title", "wood"] }]));
  expect(answer.pages![0]!.change).toEqual({
    type: "setup",
    did: ["Changed which columns of “Table” wrap their text"],
  });
  await vi.waitFor(() => expect(view("Table")!.wrapped).toEqual(["title", idOf("Wood")]));
  expect((await did(chat, "read", { page: databaseId })).text).toContain(
    "long words over several lines in Title, Wood",
  );
  const no = async (views: Views) => refused(chat, ...call(views));
  expect(await no([{ view: "Table", wrapped: ["Due"] }])).toContain(
    "What “Due” holds always fits in one line.",
  );
  expect(await no([{ view: "Table", layout: "list", wrapped: ["Wood"] }])).toContain(
    "`wrapped` is for a View whose `layout` is “table”.",
  );
  await did(chat, ...call([{ view: "Table", wrapped: [] }]));
  await vi.waitFor(() => expect(view("Table")!.wrapped).toEqual([]));
});

test("Claude changes, renames and deletes Views, and is told what can't be", async () => {
  const { chat, names, view, call, person, databaseId } = await yard("Keel");
  await did(chat, ...call([{ name: "Oak", filters: [{ property: "Wood", test: "filled" }] }]));
  const changed = await did(
    chat,
    ...call([
      { view: "oak", name: "Ash", match: "any", sorts: [{ property: "Due", down: true }] },
      { view: "Table", delete: true },
    ]),
  );
  expect(changed.pages![0]!.change).toEqual({
    type: "setup",
    did: [
      "Renamed the View “Oak” to “Ash”",
      "Changed the filter of “Ash”",
      "Changed the sorting of “Ash”",
      "Deleted the View “Table”",
    ],
  });
  await vi.waitFor(() => expect(names()).toEqual(["Ash"]));

  const no = async (views: Views) => refused(chat, ...call(views));
  expect(await no([{ view: "Ash", delete: true }])).toContain("keeps at least one View");
  expect(await no([{ view: "Beech" }])).toMatch(/no such View\. It has these:\n<.*>\n- Ash/);
  expect(await no([{ name: "ash" }])).toContain("a View of that name already");
  expect(await no([{ match: "any" }])).toContain("A new View needs a `name`");
  const filter = (condition: NonNullable<NonNullable<Views>[number]["filters"]>[number]) =>
    no([{ view: "Ash", filters: [condition] }]);
  expect(await filter({ property: "Color", test: "empty" })).toContain("- Wood (Choice)");
  expect(await filter({ property: "Wood", test: "is", value: "Teak" })).toContain("Wood: Oak, Ash");
  expect(await filter({ property: "Wood", test: "is" })).toContain("need the name of a `value`");
  expect(await filter({ property: "Due", test: "ticked" })).toContain(
    "A Date is asked one of: today, tomorrow, before-today",
  );
  expect(await no([{ view: "Ash", sorts: [{ property: "Plans" }] }])).toContain("Pages Property");

  // What the person changed since it read isn't written over.
  await person(view("Ash")!, { name: "Mine" });
  await vi.waitFor(() => expect(names()).toEqual(["Mine"]));
  expect(await no([{ view: "Mine", match: "all" }])).toContain("changed since you read it");
  await did(chat, "read", { page: databaseId });
  await did(chat, ...call([{ view: "Mine", match: "all" }]));
});

test("Claude asks for words and by the rows' titles, and reads both back", async () => {
  const { chat, databaseId, view, call } = await yard("Mast");
  await did(chat, "change_database", {
    database: databaseId,
    add: [{ name: "Who", type: "text" }],
  });
  await did(
    chat,
    ...call([
      {
        name: "Found",
        filters: [
          { property: "Title", test: "contains", words: "raft" },
          { property: "Who", test: "lacks", words: "Kim" },
        ],
        colours: [{ property: "title", test: "contains", words: "old", colour: "faint" }],
        sorts: [{ property: "Title", down: true }],
      },
    ]),
  );
  await vi.waitFor(() => expect(view("Found")).toBeDefined());
  expect(view("Found")).toMatchObject({
    filters: [
      { property: "title", test: "contains", value: "raft" },
      { test: "lacks", value: "Kim" },
    ],
    colours: [{ property: "title", test: "contains", value: "old", colour: "faint" }],
    sorts: [{ property: "title", down: true }],
  });
  expect((await did(chat, "read", { page: databaseId })).text).toContain(
    "rows where all of these are true: Title contains “raft”, Who doesn't contain “Kim”; colours, the first that is true counts: faint where Title contains “old”; sorted by Title (Z to A)",
  );
  const no = (condition: NonNullable<NonNullable<Views>[number]["filters"]>[number]) =>
    refused(chat, ...call([{ view: "Found", filters: [condition] }]));
  expect(await no({ property: "Title", test: "contains" })).toContain("need `words`");
  expect(await no({ property: "Title", test: "empty", words: "raft" })).toContain("`words` is for");
  expect(await no({ property: "Wood", test: "contains", words: "Oak" })).toContain(
    "A Choice is asked one of: is, not",
  );
});

test("Claude asks for days, one that it names too, and reads them back", async () => {
  const { chat, databaseId, view, call } = await yard("Keel");
  await did(chat, "change_database", {
    database: databaseId,
    add: [{ name: "Launch", type: "date" }],
  });
  await did(
    chat,
    ...call([
      {
        name: "Soon",
        filters: [
          { property: "Launch", test: "this-year" },
          { property: "Launch", test: "after", day: "2026-12-05" },
        ],
      },
    ]),
  );
  await vi.waitFor(() => expect(view("Soon")).toBeDefined());
  expect(view("Soon")?.filters).toMatchObject([
    { test: "this-year" },
    { test: "after", value: "2026-12-05" },
  ]);
  expect((await did(chat, "read", { page: databaseId })).text).toContain(
    "Launch is this year, Launch is after 5 Dec 2026",
  );
  const no = (condition: NonNullable<NonNullable<Views>[number]["filters"]>[number]) =>
    refused(chat, ...call([{ view: "Soon", filters: [condition] }]));
  expect(await no({ property: "Launch", test: "on" })).toContain("need a `day`");
  expect(await no({ property: "Launch", test: "today", day: "2026-12-05" })).toContain(
    "`day` is for",
  );
});

test("Claude makes boards, folds their columns and reads them back, and it is undone", async () => {
  const { chat, databaseId, idOf, optionOf, names, view, call, undo } = await yard("Rib");
  const table = view("Table")!;
  const { turn, made } = await turnOf(chat, [
    ...call([
      { name: "By state", layout: "board", before: "Table", folded: ["done"] },
      { view: "Table", layout: "board", columnsFrom: "wood", folded: ["Ash", null] },
    ]),
  ]);
  expect(made[0]!.change).toEqual({
    type: "setup",
    did: [
      "Added the View “By state”",
      "Put the Views in order",
      "Made “Table” a board",
      "“Table” takes its columns from Wood",
      "Changed what is folded in “Table”",
    ],
  });
  await vi.waitFor(() => expect(names()).toEqual(["By state", "Table"]));
  // The Status before a Choice.
  expect(view("By state")).toMatchObject({
    layout: "board",
    by: idOf("State"),
    folded: [optionOf("State", "Done")],
  });
  expect(view("Table")).toMatchObject({
    by: idOf("Wood"),
    folded: [optionOf("Wood", "Ash"), "none"],
  });
  const { text } = await did(chat, "read", { page: databaseId });
  expect(text).toContain("- By state: a board with columns from State, folded: Done; all rows");
  expect(text).toContain("- Table: a board with columns from Wood, folded: No Wood, Ash; all rows");

  const no = async (views: Views) => refused(chat, ...call(views));
  expect(await no([{ view: "Table", columnsFrom: "Due" }])).toContain("from a Status or a Choice");
  expect(await no([{ view: "Table", folded: ["Teak"] }])).toContain("Wood: Oak, Ash");
  expect(await no([{ name: "List", folded: ["Oak"] }])).toContain("folds only its `groups`");

  await undo(turn);
  await vi.waitFor(() => expect(names()).toEqual(["Table"]));
  expect(view("Table")).toEqual(table);
});

test("Claude groups rows, sets totals and filters by a number, and reads what they come to", async () => {
  const { chat, databaseId, idOf, optionOf, view, call, undo } = await yard("Thole");
  await did(chat, "change_database", {
    database: databaseId,
    add: [
      { name: "Hours", type: "number", decimals: 1 },
      { name: "Afloat", type: "number", look: "percent" },
    ],
  });
  await did(chat, "create", {
    pages: [
      { title: "Tar", in: databaseId, values: { Wood: "Oak", Hours: 2.5, Due: "2026-01-05" } },
      { title: "Oars", in: databaseId, values: { Wood: "Oak", Hours: 4, Due: "2026-01-30" } },
      { title: "Mast", in: databaseId, values: { Hours: 1, Afloat: 0.2, Due: "2026-03-01" } },
    ],
  });
  const table = view("Table")!;
  const { turn, made } = await turnOf(chat, [
    ...call([
      {
        view: "Table",
        groups: { property: "wood" },
        totals: [
          { property: "Title", total: "count" },
          { property: "Hours", total: "sum" },
        ],
        folded: ["Oak", null],
      },
      {
        name: "By month",
        groups: { property: "Due", step: "month" },
        totals: [{ property: "Due", total: "latest" }],
        filters: [{ property: "Hours", test: "more-than", number: 1 }],
        folded: ["2026-01-01"],
      },
      { name: "Afloat", filters: [{ property: "Afloat", test: "less-than", number: 0.15 }] },
    ]),
  ]);
  expect(made[0]!.change).toEqual({
    type: "setup",
    did: [
      "Grouped “Table” by Wood",
      "Changed the totals of “Table”",
      "Changed what is folded in “Table”",
      "Added the View “By month”",
      "Added the View “Afloat”",
    ],
  });
  await vi.waitFor(() => expect(view("Afloat")).toBeDefined());
  expect(view("Table")).toMatchObject({
    groups: { property: idOf("Wood") },
    totals: [
      { property: "title", total: "count" },
      { property: idOf("Hours"), total: "sum" },
    ],
    folded: [optionOf("Wood", "Oak"), "none"],
  });
  const { text } = await did(chat, "read", { page: databaseId });
  expect(text).toContain("Totals: Count 3, Sum of Hours 7.5");
  expect(text).toContain("Oak: 2 rows, Count 2, Sum of Hours 6.5");
  expect(text).toContain("No Wood: 1 row, Count 1, Sum of Hours 1.0");
  expect(text).toContain("January 2026: 2 rows, Latest of Due 30 Jan 2026");
  expect(text).toContain("Hours is more than 1");
  expect(text).toContain("Afloat is less than 15%");

  const no = async (views: Views) => refused(chat, ...call(views));
  expect(await no([{ view: "Table", groups: { property: "Plans" } }])).toContain("Plans");
  expect(await no([{ view: "Table", groups: { property: "Wood", step: "month" } }])).toContain(
    "step",
  );
  expect(await no([{ view: "Table", totals: [{ property: "Wood", total: "sum" }] }])).toContain(
    "filled, empty",
  );
  expect(await no([{ view: "Table", folded: ["Teak"] }])).toContain("Oak");
  expect(
    await no([{ view: "Table", filters: [{ property: "Hours", test: "exactly" }] }]),
  ).toContain("`number`");

  await undo(turn);
  await vi.waitFor(() => expect(view("Table")).toEqual({ ...table, shown: expect.anything() }));
});

test("Claude makes figures and reads what they say", async () => {
  const { chat, databaseId, idOf, view, call } = await yard("Rib");
  await did(chat, "change_database", {
    database: databaseId,
    add: [{ name: "Hours", type: "number" }],
  });
  await did(chat, "create", {
    pages: [
      { title: "Tar", in: databaseId, values: { Hours: 2.5 } },
      { title: "Oars", in: databaseId, values: { Hours: 4 } },
    ],
  });
  await did(chat, ...call([{ name: "At a glance", layout: "figures" }]));
  await vi.waitFor(() =>
    expect(view("At a glance")).toMatchObject({ layout: "figures", totals: [] }),
  );
  const read = async () => (await did(chat, "read", { page: databaseId })).text;
  expect(await read()).toContain("At a glance: figures: Count; all rows");
  await did(
    chat,
    ...call([{ view: "At a glance", totals: [{ property: "Hours", total: "sum" }] }]),
  );
  await vi.waitFor(() =>
    expect(view("At a glance")!.totals).toEqual([{ property: idOf("Hours"), total: "sum" }]),
  );
  const text = await read();
  expect(text).toContain("At a glance: figures: Sum of Hours; all rows");
  expect(text).toContain("Totals: Sum of Hours 6.5");

  // A figure can be words, such as what a Formula says of the one row that is left.
  const line = 'IF([Hours]>3,"Too long","On track")';
  const light = { name: "Light", type: "formula", formula: line };
  await did(chat, "change_database", { database: databaseId, add: [light] });
  const longest = [{ property: "Hours", test: "more-than" as const, number: 3 }];
  const values = [{ property: "Light", total: "values" as const }];
  await did(chat, ...call([{ name: "How it goes", layout: "figures", totals: values }]));
  await did(
    chat,
    ...call([{ name: "Longest", layout: "figures", totals: values, filters: longest }]),
  );
  const { text: told } = await did(chat, "read", { page: databaseId });
  expect(told).toContain("Totals: Values of Light On track, Too long");
  expect(told).toContain("Totals: Values of Light Too long");

  const left = { property: "Hours", total: "sum", label: "Left to do" } as const;
  await did(chat, ...call([{ view: "At a glance", totals: [left] }]));
  await vi.waitFor(() =>
    expect(view("At a glance")!.totals).toEqual([{ ...left, property: idOf("Hours") }]),
  );
  expect(await read()).toContain("At a glance: figures: Sum of Hours, called “Left to do”;");

  const no = async (views: Views) => refused(chat, ...call(views));
  const [name, layout] = ["At a glance", "calendar" as const];
  expect(await no([{ view: name, groups: { property: "Wood" } }])).toContain("“table”");
  expect(await no([{ view: name, folded: ["Oak"] }])).toContain("`folded` is for a View");
  expect(
    await no([{ view: name, layout, totals: [{ property: "Hours", total: "sum" }] }]),
  ).toContain("“table”, “list”, “figures” or “chart”");
});

test("Claude makes a list, with groups as a table has them", async () => {
  const { chat, databaseId, idOf, view, call } = await yard("Skiffs");
  const [name, groups] = ["By wood", { property: "Wood" }];
  await did(chat, ...call([{ name, layout: "list", groups, folded: [null] }]));
  await vi.waitFor(() =>
    expect(view(name)).toMatchObject({
      layout: "list",
      groups: { property: idOf("Wood") },
      folded: ["none"],
    }),
  );
  const { text } = await did(chat, "read", { page: databaseId });
  expect(text).toContain("By wood: a list with rows in groups by Wood; all rows");
});

test("Claude makes a gallery, and says how its cards are drawn", async () => {
  const { chat, databaseId, view, call } = await yard("Yawls");
  const no = async (views: Views) => refused(chat, ...call(views));
  const [name, layout] = ["Boats", "gallery" as const];
  await did(chat, ...call([{ name, layout }]));
  await vi.waitFor(() => expect(view(name)?.gallery).toEqual({ size: "medium", preview: true }));
  await did(chat, "read", { page: databaseId });
  await did(chat, ...call([{ view: name, gallery: { preview: false } }]));
  await vi.waitFor(() => expect(view(name)?.gallery).toEqual({ size: "medium", preview: false }));
  const { text } = await did(chat, "read", { page: databaseId });
  expect(text).toContain("Boats: a gallery of medium cards; all rows");

  expect(await no([{ view: name, folded: ["Oak"] }])).toContain("`folded` is for a View");
  expect(await no([{ view: "Table", gallery: { size: "large" } }])).toContain("“gallery”");
});

test("Claude makes a calendar show a week with its hours", async () => {
  const { chat, databaseId, view, call } = await yard("Punts");
  const no = async (views: Views) => refused(chat, ...call(views));
  const [name, layout] = ["Days", "calendar" as const];
  await did(chat, "change_database", { database: databaseId, add: [{ name: "At", type: "date" }] });
  await did(chat, "read", { page: databaseId });
  await did(chat, ...call([{ name, layout, on: "At" }]));
  await vi.waitFor(() => expect(view(name)?.calendar).toEqual({ step: "month" }));
  await did(chat, "read", { page: databaseId });
  await did(chat, ...call([{ view: name, calendar: { step: "week" } }]));
  await vi.waitFor(() => expect(view(name)?.calendar).toEqual({ step: "week" }));
  const { text } = await did(chat, "read", { page: databaseId });
  expect(text).toContain(
    "Days: a calendar that shows a week with its hours, its rows on the days of At",
  );
  expect(await no([{ view: "Table", calendar: { step: "week" } }])).toContain("“calendar”");
});

test("Claude says how the rows of a View open", async () => {
  const { chat, databaseId, view, call } = await yard("Dinghies");
  const no = async (views: Views) => refused(chat, ...call(views));
  expect(view("Table")?.opens).toBeNull();
  await did(chat, "read", { page: databaseId });
  await did(chat, ...call([{ view: "Table", opens: "center" }]));
  await vi.waitFor(() => expect(view("Table")?.opens).toBe("center"));
  const { text } = await did(chat, "read", { page: databaseId });
  expect(text).toContain("a row opens in the center");
  await did(chat, ...call([{ view: "Table", opens: null }]));
  await vi.waitFor(() => expect(view("Table")?.opens).toBeNull());
  expect(await no([{ name: "Sums", layout: "figures", opens: "page" }])).toContain("`opens`");
});

test("Claude makes a timeline from one Date to another", async () => {
  const { chat, databaseId, idOf, view, call } = await yard("Ketches");
  const no = async (views: Views) => refused(chat, ...call(views));
  await did(chat, "change_database", {
    database: databaseId,
    add: [
      { name: "Begins", type: "date" },
      { name: "Ends", type: "date" },
    ],
  });
  await did(chat, "read", { page: databaseId });
  const [name, layout, on] = ["Plan", "timeline" as const, "Begins"];
  await did(chat, ...call([{ name, layout, on, timeline: { until: "Ends", step: "quarter" } }]));
  await vi.waitFor(() =>
    expect(view(name)).toMatchObject({
      on: idOf("Begins"),
      timeline: { until: idOf("Ends"), step: "quarter" },
    }),
  );
  const { text } = await did(chat, "read", { page: databaseId });
  expect(text).toContain(
    "Plan: a timeline that shows a quarter at once, its rows begin on Begins and end on Ends; all rows",
  );

  expect(await no([{ view: name, timeline: { until: "Wood" } }])).toContain("come from a Date");
  expect(await no([{ view: "Table", timeline: { step: "year" } }])).toContain("“timeline”");
});

test("Claude makes a dashboard of other Views, by their names", async () => {
  const { chat, databaseId, view, call } = await yard("Cutters");
  const no = async (views: Views) => refused(chat, ...call(views));
  const [name, layout] = ["Overview", "dashboard" as const];
  await did(
    chat,
    ...call([
      { name: "How many", layout: "figures" },
      { name, layout, tiles: [{ view: "How many", wide: true }, { view: "table" }] },
    ]),
  );
  await vi.waitFor(() =>
    expect(view(name)?.tiles).toEqual([
      { view: view("How many")!.id, wide: true },
      { view: view("Table")!.id, wide: false },
    ]),
  );
  const { text } = await did(chat, "read", { page: databaseId });
  expect(text).toContain(
    "Overview: a dashboard that shows these Views: How many (the whole width), Table; all rows",
  );

  expect(await no([{ view: name, tiles: [{ view: name }] }])).toContain("- Table\n- How many");
  expect(await no([{ view: name, tiles: [{ view: "Table" }, { view: "Table" }] }])).toContain(
    "each of its Views once",
  );
  expect(await no([{ view: "Table", tiles: [] }])).toContain("“dashboard”");

  await did(chat, "read", { page: databaseId });
  await did(chat, ...call([{ view: "How many", delete: true }]));
  const { text: after } = await did(chat, "read", { page: databaseId });
  expect(after).toContain("Overview: a dashboard that shows these Views: Table; all rows");
});

test("Claude makes a feed", async () => {
  const { chat, databaseId, view, call } = await yard("Sloops");
  await did(chat, ...call([{ name: "News", layout: "feed" }]));
  await vi.waitFor(() => expect(view("News")?.layout).toBe("feed"));
  const { text } = await did(chat, "read", { page: databaseId });
  expect(text).toContain("News: a feed: each row with the beginning of its Page; all rows");
});

test("Claude makes a chart and reads its numbers", async () => {
  const { chat, databaseId, idOf, view, call, undo } = await yard("Keel");
  await did(chat, "change_database", {
    database: databaseId,
    add: [{ name: "Hours", type: "number" }],
  });
  await did(chat, "create", {
    pages: [
      { title: "Tar", in: databaseId, values: { Hours: 2.5, Due: "2026-01-05" } },
      { title: "Oars", in: databaseId, values: { Hours: 4, Due: "2026-03-30" } },
      { title: "Mast", in: databaseId, values: { Hours: 1 } },
    ],
  });
  await did(
    chat,
    ...call([
      {
        name: "Over time",
        layout: "chart",
        groups: { property: "Due" },
        chart: { kind: "line", running: true },
        totals: [{ property: "Hours", total: "sum" }],
      },
    ]),
  );
  await vi.waitFor(() =>
    expect(view("Over time")).toMatchObject({
      layout: "chart",
      groups: { property: idOf("Due"), step: "month" },
      chart: { kind: "line", running: true },
    }),
  );
  const read = async () => (await did(chat, "read", { page: databaseId })).text;
  const text = await read();
  expect(text).toContain(
    "Over time: a chart that draws a line, each added to those before it, totals: Sum of Hours, along it stands the month of Due; all rows",
  );
  expect(text).toContain("January 2026: Sum of Hours 2.5");
  expect(text).toContain("February 2026: Sum of Hours 2.5");
  expect(text).toContain("March 2026: Sum of Hours 6.5");
  expect(text).toContain("1 row has no Due and isn't drawn.");

  const { turn, made } = await turnOf(chat, [
    ...call([{ view: "Over time", chart: { kind: "parts" } }]),
  ]);
  expect(made[0]!.change).toMatchObject({ did: ["“Over time” draws parts of a whole"] });
  expect(await read()).toContain("March 2026: Sum of Hours 4 (53%)");
  await undo(turn);
  await vi.waitFor(() => expect(view("Over time")!.chart).toEqual({ kind: "line", running: true }));

  // Without groups of its own it goes by the first Property that can.
  await did(chat, "read", { page: databaseId });
  await did(chat, ...call([{ name: "New", layout: "chart" }]));
  await vi.waitFor(() => expect(view("New")!.groups).not.toBeNull());

  const no = async (views: Views) => refused(chat, ...call(views));
  expect(await no([{ view: "Over time", groups: null }])).toContain("A chart needs `groups`");
  expect(await no([{ view: "Over time", folded: ["2026-01-01"] }])).toContain(
    "`folded` is for a View",
  );
  expect(await no([{ view: "Table", chart: { kind: "line" } }])).toContain("“chart”");
});

test("Claude can't make a board without a Status or a Choice, but adds one in the same call", async () => {
  const { chat, databaseId } = await yard("Bow");
  const { pages: made } = await did(chat, "create", {
    pages: [{ title: "Ropes", database: { properties: [{ name: "Length", type: "number" }] } }],
  });
  const database = made![0]!.id;
  expect(database).not.toBe(databaseId);
  const views: Views = [{ view: "Table", layout: "board" }];
  expect(await refused(chat, "change_database", { database, views })).toContain(
    "A board needs a Status or a Choice",
  );
  const add = [{ name: "Use", type: "choice" as const, choices: ["Mooring", "Rigging"] }];
  const { text } = await did(chat, "change_database", { database, add, views });
  expect(text).toContain("Table: a board with columns from Use; all rows");
});

test("Claude colours rows by rules, reads them, and it is undone", async () => {
  const { chat, databaseId, idOf, optionOf, view, call, undo } = await yard("Keel");
  await did(chat, "read", { page: databaseId });
  const { turn, made } = await turnOf(chat, [
    ...call([
      {
        view: "Table",
        colours: [
          { property: "Due", test: "before-today", colour: "red" },
          { property: "wood", test: "is", value: "Oak", colour: "faint" },
        ],
      },
    ]),
  ]);
  expect(made[0]!.change).toEqual({ type: "setup", did: ["Changed the colors of “Table”"] });
  await vi.waitFor(() =>
    expect(view("Table")!.colours).toEqual([
      { property: idOf("Due"), test: "before-today", colour: "red" },
      { property: idOf("Wood"), test: "is", value: optionOf("Wood", "Oak"), colour: "faint" },
    ]),
  );
  const { text } = await did(chat, "read", { page: databaseId });
  expect(text).toContain(
    "colours, the first that is true counts: red where Due is before today, faint where Wood is Oak",
  );
  const no = async (views: Views) => refused(chat, ...call(views));
  expect(
    await no([{ view: "Table", colours: [{ property: "Due", test: "ticked", colour: "red" }] }]),
  ).toContain("A Date is asked one of");

  await undo(turn);
  await vi.waitFor(() => expect(view("Table")!.colours).toEqual([]));
});

test("Claude makes a calendar and picks its days, and it is undone", async () => {
  const { chat, databaseId, idOf, view, call, undo } = await yard("Tide");
  const table = view("Table")!;
  const add = [
    { name: "Launched", type: "date" as const },
    { name: "Checked", type: "formula" as const, formula: "[Launched]+30" },
  ];
  await did(chat, "change_database", { database: databaseId, add });
  const { turn, made } = await turnOf(chat, [
    ...call([
      { name: "Months", layout: "calendar" },
      { view: "Table", layout: "calendar", on: "checked" },
    ]),
  ]);
  expect(made[0]!.change).toEqual({
    type: "setup",
    did: [
      "Added the View “Months”",
      "Made “Table” a calendar",
      "“Table” takes its days from Checked",
    ],
  });
  await vi.waitFor(() => expect(view("Table")!.on).toBe(idOf("Checked")));
  // The first Date, as none is marked as the due date.
  expect(view("Months")).toMatchObject({ layout: "calendar", on: idOf("Due") });
  const { text } = await did(chat, "read", { page: databaseId });
  expect(text).toContain("- Months: a calendar with its rows on the days of Due; all rows");

  const no = async (views: Views) => refused(chat, ...call(views));
  expect(await no([{ view: "Months", on: "Wood" }])).toContain("from a Date, or a Formula");
  expect(await no([{ name: "List", on: "Due" }])).toContain("`layout` is “calendar”");

  await undo(turn);
  await vi.waitFor(() => expect(view("Months")).toBeUndefined());
  expect(view("Table")).toMatchObject({ layout: table.layout, on: null });
});

test("Undo of a turn takes a new View back, and a deleted one comes back as it was", async () => {
  const { chat, names, view, call, undo } = await yard("Mast");
  const table = view("Table")!;
  const { turn } = await turnOf(chat, [
    ...call([
      { name: "Oak" },
      { view: "Oak", sorts: [{ property: "Due" }] },
      { view: "Table", delete: true },
    ]),
  ]);
  await vi.waitFor(() => expect(names()).toEqual(["Oak"]));
  expect((await undo(turn))[0]!.left).toEqual([]);
  await vi.waitFor(() => expect(names()).toEqual(["Table"]));
  expect(view("Table")).toEqual(table);
  await undo(turn, true);
  await vi.waitFor(() => expect(names()).toEqual(["Oak"]));
  expect(view("Oak")!.sorts).toHaveLength(1);
});

test("Undo leaves a View that the person changed since, and names it", async () => {
  const { chat, names, view, call, person, undo, idOf } = await yard("Boom");
  const { turn } = await turnOf(chat, [
    ...call([
      { name: "Oak" },
      { view: "Table", sorts: [{ property: "Due" }], match: "any", shown: ["Due", "Wood"] },
    ]),
  ]);
  await vi.waitFor(() => expect(names()).toEqual(["Table", "Oak"]));
  await person(view("Oak")!, { name: "Oaks" });
  await person(view("Table")!, { sorts: [{ property: idOf("Wood"), down: false }] });
  const [undone] = await undo(turn);
  expect(undone!.left).toEqual([
    { what: "view", view: "Table" },
    { what: "view", view: "Oaks" },
  ]);
  await vi.waitFor(() => expect(view("Table")!.match).toBe("all"));
  expect(names()).toEqual(["Table", "Oaks"]);
  expect(view("Table")).toMatchObject({
    sorts: [{ property: idOf("Wood") }],
    shown: [idOf("Wood"), idOf("State"), idOf("Due"), idOf("Plans")],
  });
});

test("Undo takes a View's conditions back with how they are joined, or leaves both", async () => {
  const { chat, databaseId, view, call, person, undo, idOf } = await yard("Gaff");
  const due = (asks: "today" | "before-today" | "empty") => ({
    property: idOf("Due"),
    test: asks,
  });
  const filtered = call([
    {
      view: "Table",
      match: "any",
      filters: [
        { property: "Due", test: "today" },
        { property: "Due", test: "before-today" },
      ],
    },
  ]);
  const { turn } = await turnOf(chat, [...filtered]);
  const filters = [due("today"), due("before-today"), due("empty")];
  await vi.waitFor(() => expect(view("Table")!.filters).toHaveLength(2));
  await person(view("Table")!, { filters });
  expect((await undo(turn))[0]!.left).toEqual([{ what: "view", view: "Table" }]);
  // With all of them to be true there would be no row left.
  await vi.waitFor(() => expect(view("Table")).toMatchObject({ match: "any", filters }));

  // One of the two alone, on top of what the person had: it goes back to that.
  await did(chat, "read", { page: databaseId });
  const joined = await turnOf(chat, [...call([{ view: "Table", match: "all" }])]);
  await person(view("Table")!, { sorts: [{ property: idOf("Due"), down: false }] });
  expect((await undo(joined.turn))[0]!.left).toEqual([]);
  await vi.waitFor(() => expect(view("Table")).toMatchObject({ match: "any", filters }));

  await did(chat, "read", { page: databaseId });
  const again = await turnOf(chat, [...call([{ view: "Table", match: "all" }])]);
  await person(view("Table")!, { filters: [due("today")] });
  expect((await undo(again.turn))[0]!.left).toEqual([{ what: "view", view: "Table" }]);
  expect(view("Table")).toMatchObject({ match: "all", filters: [due("today")] });
});

test("Undo puts columns back in their order, unless someone else put them in another", async () => {
  const { chat, databaseId, view, call, person, undo, idOf } = await yard("Yawl");
  const [wood, state, due, plans] = ["Wood", "State", "Due", "Plans"].map(idOf);
  const shown = () => view("Table")!.shown;
  const reversed = call([{ view: "Table", shown: ["Plans", "Due", "State", "Wood"] }]);
  const { turn } = await turnOf(chat, [...reversed]);
  await vi.waitFor(() => expect(shown()).toEqual([plans, due, state, wood]));
  // One hidden and one added meanwhile: the others still go back.
  const { property } = await loom.client.database.addProperty({
    databaseId,
    name: "Sails",
    type: "number",
    view: view("Table")!.id,
  });
  const sails = property.id;
  await person(view("Table")!, { shown: [plans, state, wood, sails] });
  expect((await undo(turn))[0]!.left).toEqual([]);
  await vi.waitFor(() => expect(shown()).toEqual([wood, state, plans, sails]));
  expect((await undo(turn, true))[0]!.left).toEqual([]);
  await vi.waitFor(() => expect(shown()).toEqual([plans, state, wood, sails]));

  // Moved by the person since: their order stays, and is named.
  await person(view("Table")!, { shown: [state, plans, wood, sails] });
  expect((await undo(turn))[0]!.left).toEqual([{ what: "view", view: "Table" }]);
  expect(shown()).toEqual([state, plans, wood, sails]);
});

test("Undo leaves a Property and a value that a View of the person's asks for, and names them", async () => {
  const { chat, databaseId, window, idOf, optionOf, view, call, person, undo } = await yard("Jib");
  const setUp = (more: object): ["change_database", object] => [
    "change_database",
    { database: databaseId, ...more },
  ];
  const asks = (property: string) => ({ property: idOf(property), test: "ticked" as const });
  const { turn } = await turnOf(
    chat,
    setUp({
      add: [
        { name: "Sound", type: "checkbox" },
        { name: "Dry", type: "checkbox" },
        { name: "Sold", type: "checkbox" },
        { name: "Paid", type: "checkbox" },
      ],
      change: [{ property: "Wood", choices: [{ name: "Teak" }, { name: "Elm" }] }],
    }),
    [
      ...call([
        { name: "Sold", filters: [{ property: "Sold", test: "ticked" }] },
        { view: "Table", sorts: [{ property: "Paid" }] },
      ]),
    ],
  );
  await vi.waitFor(() => expect(view("Sold")).toBeDefined());
  const filters = [
    asks("Sound"),
    { property: idOf("Wood"), test: "not" as const, value: optionOf("Wood", "Teak") },
  ];
  const mine = await loom.client.database.addView({ databaseId, name: "Mine" });
  await person(mine.view, { filters, sorts: [{ property: idOf("Dry"), down: false }] });
  await vi.waitFor(() => expect(view("Mine")?.filters).toHaveLength(2));

  const [undone] = await undo(turn);
  expect(undone!.left).toHaveLength(3);
  expect(undone!.left).toEqual(
    expect.arrayContaining([
      { what: "property", property: "Sound" },
      { what: "property", property: "Dry" },
      { what: "option", property: "Wood", option: "Teak" },
    ]),
  );
  // What only Claude's own Views asked for goes with them.
  await vi.waitFor(() =>
    expect(window.names).toEqual(["Wood", "State", "Due", "Plans", "Sound", "Dry"]),
  );
  expect(view("Mine")).toMatchObject({ filters, sorts: [{ property: idOf("Dry"), down: false }] });
  expect(view("Table")!.sorts).toEqual([]);
  const { options } = window.setup!.properties.find(({ name }) => name === "Wood")!;
  expect(options!.filter(({ deleted }) => !deleted).map(({ name }) => name)).toEqual([
    "Oak",
    "Ash",
    "Teak",
  ]);

  // The next condition counts beside them, and Redo brings the rest.
  await person(view("Mine")!, { filters: [filters[0]!] });
  expect((await undo(turn, true))[0]!.left).toEqual([]);
  await vi.waitFor(() => expect(window.names).toHaveLength(8));
  expect(view("Mine")!.filters).toEqual([filters[0]]);
});

test("Undo leaves what a View that stays asks for", async () => {
  const { chat, databaseId, window, names, view, call, person, undo } = await yard("Luff");
  const { turn } = await turnOf(
    chat,
    ["change_database", { database: databaseId, add: [{ name: "Sold", type: "checkbox" }] }],
    [...call([{ name: "Sold", filters: [{ property: "Sold", test: "ticked" }] }])],
  );
  await vi.waitFor(() => expect(view("Sold")).toBeDefined());
  await person(view("Sold")!, { name: "Gone" });
  expect((await undo(turn))[0]!.left).toEqual([
    { what: "view", view: "Gone" },
    { what: "property", property: "Sold" },
  ]);
  expect(names()).toEqual(["Table", "Gone"]);
  expect(window.names).toContain("Sold");
  expect(view("Gone")!.filters).toHaveLength(1);
});

test("Undo leaves a Property that a board of the person's has its columns from, and names it", async () => {
  const { chat, databaseId, window, idOf, view, person, undo } = await yard("Spar");
  const setUp = (more: object): ["change_database", object] => [
    "change_database",
    { database: databaseId, ...more },
  ];
  const { turn } = await turnOf(
    chat,
    setUp({
      add: [
        { name: "Size", type: "choice", choices: ["Small", "Large"] },
        { name: "Berth", type: "choice", choices: ["Quay"] },
        { name: "Crew", type: "choice" },
      ],
    }),
    setUp({ change: [{ property: "Crew", choices: [{ name: "Two" }] }] }),
  );
  await vi.waitFor(() => expect(window.names).toContain("Crew"));
  const boards = ["Size", "Crew"].map((name) => ({ name, by: idOf(name) }));
  for (const { name, by } of boards) {
    const mine = await loom.client.database.addView({ databaseId, name, layout: "board" });
    await person(mine.view, { by });
  }
  // A table only remembers what its columns came from.
  await person(view("Table")!, { layout: "board", by: idOf("Berth") });
  await person(view("Table")!, { layout: "table" });

  const [undone] = await undo(turn);
  expect(undone!.left).toEqual([
    { what: "property", property: "Size" },
    { what: "property", property: "Crew" },
  ]);
  await vi.waitFor(() => expect(window.names).not.toContain("Berth"));
  for (const { name, by } of boards) expect(view(name)).toMatchObject({ layout: "board", by });
  const columns = (name: string) =>
    window
      .setup!.properties.find((each) => each.name === name)!
      .options!.flatMap((each) => (each.deleted ? [] : [each.name]));
  expect(columns("Size")).toEqual(["Small", "Large"]);
  expect(columns("Crew")).toEqual(["Two"]);
});

test("Claude sees the rows in the one order by hand", async () => {
  const { chat, databaseId } = await yard("Oar");
  await did(chat, "create", {
    pages: ["Skiff", "Punt", "Raft"].map((title) => ({ title, in: databaseId })),
  });
  const all = async (): Promise<Page[]> => {
    for await (const { type, data } of await loom.client.page.list()) {
      if (type === "snapshot") return rowsIn(data, { id: databaseId });
    }
    throw new Error("The stream ended");
  };
  const [first, , last] = await all();
  await loom.client.page.move({ pageId: last!.id, to: { beside: first!.id, edge: "before" } });
  const inOrder = (await all()).map(({ title }) => title);
  const { text } = await did(chat, "read", { page: databaseId });
  const lines = [...text.matchAll(/^\| \[(\w+)\]/gm)].map(([, title]) => title);
  expect(lines).toEqual(inOrder);
  expect(lines[0]).toBe(last!.title);
});

test("Claude has a Custom block draw a View, and its Page knows which", async () => {
  const { chat, databaseId, view, call } = await yard("Skiffs");
  const no = async (views: Views) => refused(chat, ...call(views));
  const text = "```html\n<script>loom.onRows(() => {})</script>\n```";
  const { pages } = await did(chat, "create", { pages: [{ title: "Fleet", block: true, text }] });
  const { id } = pages![0]!;
  const block = `/pages/${id}`;
  await did(chat, ...call([{ name: "Fleet", layout: "custom", block }]));
  await vi.waitFor(() => expect(view("Fleet")).toMatchObject({ layout: "custom", block: id }));
  const read = await did(chat, "read", { page: databaseId });
  expect(read.text).toContain(`Fleet: a Custom block draws its rows: ${block}; all rows`);
  expect(await loom.client.page.blockCode({ pageId: id })).toContain("loom.onRows");
  const drawn = await loom.client.page.drawsViews({ pageId: id });
  expect(drawn).toEqual([{ databaseId, viewId: view("Fleet")!.id }]);

  expect(await no([{ name: "Bare", layout: "custom" }])).toContain("Make that first");
  expect(await no([{ view: "Table", block }])).toContain("“custom”");
  expect(await no([{ view: "Fleet", block: `/pages/${databaseId}` }])).toContain(
    "that Page is none",
  );

  // In a Page's text it is a line of its own, and reads as it was written.
  const inText = `\`\`\`view\ndatabase: /pages/${databaseId}\nlayout: "custom"\nblock: "${block}"\n\`\`\``;
  const page = await did(chat, "create", { pages: [{ title: "Harbor", text: inText }] });
  const harbor = await did(chat, "read", { page: page.pages![0]!.id });
  expect(harbor.text).toContain(`block: "${block}"`);
});

test("Claude shows rows as sub-items, each under the row it links to", async () => {
  const { chat, databaseId, idOf, view, call, undo } = await yard("Keel");
  await did(chat, "change_database", {
    database: databaseId,
    add: [{ name: "Part of", type: "pages", linksTo: databaseId, single: true }],
  });
  const { turn, made } = await turnOf(chat, [...call([{ view: "Table", under: "part of" }])]);
  expect(made[0]!.change).toEqual({
    type: "setup",
    did: ["“Table” shows sub-items by Part of"],
  });
  await vi.waitFor(() => expect(view("Table")!.under).toBe(idOf("Part of")));
  const { text } = await did(chat, "read", { page: databaseId });
  expect(text).toContain("Table: a table, each row under the one its Part of links to; all rows");

  const no = async (views: Views) => refused(chat, ...call(views));
  // It can link to any Page, and to several.
  expect(await no([{ view: "Table", under: "Plans" }])).toContain("`linksTo` this same Database");
  expect(await no([{ view: "Table", layout: "board", under: "Part of" }])).toContain(
    "`under` is for a View",
  );

  await undo(turn);
  await vi.waitFor(() => expect(view("Table")!.under).toBeNull());
});
