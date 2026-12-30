// Claude, and Formulas, over the wire: it writes the line the person would, gets the
// same words when it doesn't work, and reads, finds and undoes what comes of it. What
// is worked out from Pages it doesn't see it is never told.

import { propertiesOf } from "@loom/databases";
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

/** A chat that made a Database of parts with two Formulas and three rows. */
async function parts(name: string) {
  const { id: projectId } = await loom.client.project.add({ name });
  const chat = await AgentChat.start(loom, projectId, "full-access");
  const { pages: made } = await did(chat, "create", {
    pages: [
      {
        title: "Parts",
        database: {
          properties: [
            { name: "Price", type: "number", look: "euro" },
            { name: "Amount", type: "number" },
            { name: "Shelf", type: "choice", choices: ["Top", "Low"] },
            { name: "Each", type: "formula", formula: "[Price] / [Amount]", look: "euro" },
            { name: "Dear", type: "formula", formula: '=and([each]>2, [Shelf]="Top")' },
          ],
        },
      },
    ],
  });
  const databaseId = made![0]!.id;
  const row = (title: string, Price: number, Amount: number | null) => ({
    title,
    in: databaseId,
    values: { Price, Amount, Shelf: "Top" },
  });
  const { pages: rows } = await did(chat, "create", {
    pages: [row("Mast", 12, 3), row("Rope", 3, 0), row("Sail", 90, null)],
  });
  const window = await DatabaseWindow.open(loom, databaseId);
  return { projectId, chat, databaseId, window, rows: rows! };
}

test("Claude writes Formulas, and reads what each row gives", async () => {
  const { chat, databaseId, window, rows } = await parts("Hull");
  const { formula } = window.setup!.properties.find(({ name }) => name === "Dear")!;
  expect(formula).toMatch(/^AND\(\{property:.*\{value:/);
  const { text } = await did(chat, "read", { page: databaseId });
  expect(text).toContain("Each (Formula: [Price] / [Amount]; gives a Number; in euros)");
  expect(text).toContain('Dear (Formula: AND([Each]>2, [Shelf]="Top"); gives a Checkbox)');
  expect(text).toContain(`[Mast](/pages/${rows[0]!.id}) | 12 | 3 | Top | 4 | yes |`);
  expect(text).toContain(`[Rope](/pages/${rows[1]!.id}) | 3 | 0 | Top | #DIV/0! | #DIV/0! |`);
  expect(text).toContain(`[Sail](/pages/${rows[2]!.id}) | 90 |  | Top |  | no |`);
  expect((await did(chat, "read", { page: rows[1]!.id })).text).toContain(
    "- Each (Formula): #DIV/0! (It divides by 0.)",
  );
});

test("Claude finds rows by what a Formula gives, and never sets it", async () => {
  const { chat, databaseId, rows } = await parts("Deck");
  const found = async (where: object) =>
    (await did(chat, "find", { in: databaseId, where: [where] })).pages?.map(({ title }) => title);
  expect(await found({ property: "Each", from: 4 })).toEqual(["Mast"]);
  expect(await found({ property: "Dear", is: true })).toEqual(["Mast"]);
  // One with an error has no value.
  expect(await found({ property: "Each", is: null })).toEqual(["Rope", "Sail"]);
  expect(await found({ property: "Each", not: null })).toEqual(["Mast"]);
  const edits = [{ page: rows[0]!.id, values: { Each: 5 } }];
  expect(await refused(chat, "edit", { edits })).toContain("Loom works this value out itself.");
});

test("A line that doesn't work comes back with the same words and the spot", async () => {
  const { chat, databaseId } = await parts("Bow");
  const change = (property: string, to: object) =>
    refused(chat, "change_database", { database: databaseId, change: [{ property, ...to }] });
  const wrong = await change("Each", { formula: "[Prise]*2" });
  expect(wrong).toContain("«[Prise]»*2");
  expect(wrong).toContain("There is no Property called Prise. Did you mean Price?");
  expect(await change("Each", { formula: 'IF([Dear],1,"no")' })).toMatch(/Each.*Dear|one kind/i);
  expect(await change("Price", { formula: "1+1" })).toContain("Only a Formula has a line.");
  expect(await change("Dear", { look: "euro" })).toContain("a Formula that gives one");
  expect(await change("Each", { type: "number" })).toContain("A Formula can't become another type");
  const add = (given: object) =>
    refused(chat, "change_database", { database: databaseId, add: [{ name: "New", ...given }] });
  expect(await add({ type: "formula" })).toContain("a Formula needs its line");
  expect(await add({ type: "formula", formula: "[Later]" })).toContain("no Property called Later");
  expect(await add({ type: "text", formula: "1" })).toContain("`formula` is for a Formula");
});

test("Claude changes a line and sorts a View by it, and Undo takes both back", async () => {
  const { chat, databaseId, window } = await parts("Stern");
  const setup = () =>
    propertiesOf(window.setup!).map(({ name, formula, look }) => [name, formula, look]);
  const before = setup();
  const { turn, made } = await turnOf(chat, [
    "change_database",
    {
      database: databaseId,
      change: [{ property: "Each", name: "Together", formula: "[Price]*[Amount]", decimals: 0 }],
      add: [{ name: "Half", type: "formula", formula: "[Together]/2" }],
      views: [
        {
          view: "Table",
          sorts: [{ property: "Half", down: true }],
          filters: [{ property: "Dear", test: "ticked" }],
        },
      ],
    },
  ]);
  expect(made[0]!.change).toMatchObject({
    did: expect.arrayContaining(["Changed the Formula of Together", "Added Half"]),
  });
  await vi.waitFor(() => expect(window.setup!.views[0]!.sorts).toHaveLength(1));
  const { text } = await did(chat, "read", { page: databaseId });
  expect(text).toContain("sorted by Half (Largest first)");
  expect(text).toContain("rows where all of these are true: Dear is checked");

  const undone = await loom.client.session.undoTurn({ sessionId: chat.id, turn, again: false });
  expect(undone.pages.flatMap(({ left }) => left)).toEqual([]);
  await vi.waitFor(() => expect(setup()).toEqual(before));
});

test("What a View may be set to is the same for Claude as for the person, in words of its own", async () => {
  const { chat, databaseId, window } = await parts("Boom");
  const view = async (to: object) =>
    refused(chat, "change_database", { database: databaseId, views: [{ view: "Table", ...to }] });
  const { id: viewId } = window.setup!.views[0]!;
  const idOf = (name: string) => window.setup!.properties.find((each) => each.name === name)!.id;
  const person = (to: object) => loom.client.database.changeView({ databaseId, viewId, ...to });
  const each = { property: idOf("Each"), down: false };
  const late = { property: idOf("Each"), test: "filled" };
  await person({ sorts: [each], filters: [late] });

  await loom.client.database.removeProperty({ databaseId, propertyId: idOf("Amount") });
  await vi.waitFor(() =>
    expect(window.setup!.properties.find(({ name }) => name === "Amount")!.deleted).toBe(true),
  );
  await did(chat, "read", { page: databaseId });

  const dear = { property: idOf("Dear") };
  await expect(person({ sorts: [{ ...dear, down: false }] })).rejects.toThrow(
    "Rows can't be sorted by Dear, which doesn't work now.",
  );
  await expect(person({ filters: [{ ...dear, test: "ticked" }] })).rejects.toThrow(
    "Dear doesn't work now, so nothing can be asked of it.",
  );
  expect(await view({ sorts: [{ property: "Dear" }] })).toContain("a Formula that doesn't work");
  expect(await view({ filters: [{ property: "Dear", test: "ticked" }] })).toContain(
    "A Formula that doesn't work can't be asked.",
  );
  // What it goes by already may stay, beside something new.
  await did(chat, "change_database", {
    database: databaseId,
    views: [
      {
        view: "Table",
        sorts: [{ property: "Each" }, { property: "Price" }],
        filters: [
          { property: "Each", test: "filled" },
          { property: "Price", test: "filled" },
        ],
      },
    ],
  });
  await vi.waitFor(() => expect(window.setup!.views[0]!.sorts).toHaveLength(2));
  expect(window.setup!.views[0]!.filters[0]).toEqual(late);
});

const day = (date: number, hour: number) => new Date(2026, 11, date, hour, 30);

test("What reads today's date moves on at midnight, where Claude reads and finds by it", async () => {
  const own = await spawnServer(["--agent", "fake"], { clock: day(28, 23) });
  const its = await connectClient(own);
  try {
    const { id: projectId } = await its.client.project.add({ name: "Lofts" });
    const chat = await AgentChat.start(its, projectId, "full-access");
    const properties = [
      { name: "Due", type: "date" },
      { name: "Done", type: "checkbox" },
      { name: "Overdue", type: "formula", formula: "AND([Due]<TODAY(),NOT([Done]))" },
      {
        name: "Note",
        type: "formula",
        formula: 'IF([Overdue],"Late by "&DAYS(TODAY(),[Due]),LEFT([Title],2)&MONTH([Due]))',
      },
    ];
    const { pages: made } = await did(chat, "create", {
      pages: [{ title: "Jobs", database: { properties } }],
    });
    const databaseId = made![0]!.id;
    await did(chat, "create", {
      pages: [
        { title: "Caulk", in: databaseId, values: { Due: "2026-12-28" } },
        { title: "Paint", in: databaseId, values: { Due: "2026-12-29" } },
      ],
    });
    const overdue = async () => {
      const where = [{ property: "Overdue", is: true }];
      return (await did(chat, "find", { in: databaseId, where })).pages?.map(({ title }) => title);
    };
    expect(await overdue()).toEqual([]);
    expect((await did(chat, "read", { page: databaseId })).text).toContain("| no | Ca12 |");
    await own.setClock(day(29, 0));
    expect(await overdue()).toEqual(["Caulk"]);
    expect((await did(chat, "read", { page: databaseId })).text).toContain("| yes | Late by 1 |");
  } finally {
    its.close();
    await own.stop();
  }
});

test("What a mentioned row's Formula reads beyond that row isn't told", async () => {
  const { projectId, databaseId, chat, rows } = await parts("Keel");
  const { client } = loom;
  await did(chat, "change_database", {
    database: databaseId,
    add: [{ name: "Goes with", type: "pages", linksTo: databaseId }],
  });
  const [mast, rope] = [rows[0]!, rows[1]!];
  const link = { page: mast.id, values: { "Goes with": [`/pages/${rope.id}`] } };
  await did(chat, "edit", { edits: [link] });
  await did(chat, "change_database", {
    database: databaseId,
    add: [
      { name: "Own", type: "formula", formula: "[Price]*2" },
      { name: "Theirs", type: "formula", formula: "IFERROR(SUM([Goes with].[Price]),0)" },
      { name: "Linked", type: "formula", formula: 'TEXTJOIN(",",TRUE,[Parts].[Title])' },
    ],
  });
  expect((await did(chat, "read", { page: mast.id })).text).toContain("- Theirs (Formula): 3");
  expect((await did(chat, "read", { page: rope.id })).text).toContain("- Linked (Formula): Mast");

  const { id: elsewhere } = await client.project.add({ name: "Elsewhere" });
  for (const [row, hidden, own] of [
    [mast, "Theirs", 24],
    [rope, "Linked", 6],
  ] as const) {
    const other = await AgentChat.start(loom, elsewhere, "full-access");
    await other.say("Look at this", { mentions: [{ pageId: row.id }] });
    const { text } = await did(other, "read", { page: row.id });
    expect(text).toContain(`- Own (Formula): ${own}`);
    expect(text).toContain(`- ${hidden} (Formula): reads another Project`);
  }
  expect(projectId).not.toBe(elsewhere);
});

// To make the rows takes a slow machine longer than a test has; what is timed is the question.
test("1,000 rows with 5 Formulas are read and asked about quickly", async () => {
  const { chat, databaseId } = await parts("Fleet");
  await did(chat, "change_database", {
    database: databaseId,
    add: [
      { name: "Sum", type: "formula", formula: "[Price]*[Amount]" },
      { name: "More", type: "formula", formula: "ROUND([Sum]*1.19,2)" },
      { name: "Said", type: "formula", formula: '[Title]&": "&[More]' },
    ],
  });
  for (let count = 0; count < 20; count += 1) {
    const pages = Array.from({ length: 50 }, (_, index) => ({
      title: `Part ${count * 50 + index}`,
      in: databaseId,
      values: { Price: index, Amount: count },
    }));
    await did(chat, "create", { pages });
  }
  const before = performance.now();
  const where = [{ property: "More", from: 1100 }];
  const { text } = await did(chat, "find", { in: databaseId, where });
  const took = performance.now() - before;
  console.log(`Found by a Formula among 1,000 rows: ${Math.round(took)} ms`);
  expect(text).toContain("Part 999");
  expect(took).toBeLessThan(3000);
}, 60_000);
