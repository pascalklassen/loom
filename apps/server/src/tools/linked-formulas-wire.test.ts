// What a chat is told of Formulas that read Pages of another Project, over the wire
// (docs/adr/0007-agents-see-one-project.md): never a value, nor a name, nor how many there
// are. Every way to get at one is in a table of attempts, and what each answers is held
// against all that the other Project has. An All Projects chat is told everything.

import { plainView } from "@loom/databases";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { did, refused, turnOf } from "../testing/claude-calls.ts";
import { DatabaseWindow } from "../testing/database-window.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { DatabaseList, databaseOf, rowIn } from "../testing/linked-databases.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { writtenPage } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let list: DatabaseList;
let here: Awaited<ReturnType<typeof garden>>;
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"]);
  loom = await connectClient(server);
  list = await DatabaseList.open(loom);
  here = await garden();
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

/** Anything of the other Project's: its names, its titles and its numbers. */
const secrets = /zephyr|umbra|ferrous|nightjar|quill|7341|14682|1835/i;

/** An address and the mark around a Page's words, made at random: now and then one holds 7341. */
const madeAtRandom = /page-content-[\da-f]{12}|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/g;

/** Without what the row's own link says, which is the title of the one Page it leads to. */
const besideItsLink = (text: string) =>
  text
    .split("\n")
    .map((line) => line.replace(`[Nightjar](/pages/${here.nightjar.id})`, ""))
    .join("\n")
    .replaceAll(madeAtRandom, "");

/** Specs in one Project; what links to them, and what they link to, in another. */
async function garden() {
  const { client } = loom;
  const { id: projectId } = await client.project.add({ name: "Garden" });
  const { id: other } = await client.project.add({ name: "Elsewhere" });
  const specs = await databaseOf(loom, projectId, "Specs", [
    { name: "Budget", type: "number" },
    { name: "Stage", type: "choice" },
  ]);
  const zephyr = await databaseOf(loom, other, "Zephyr jobs", [
    { name: "Spec", type: "pages", linksTo: specs.id, single: true },
    { name: "Quill", type: "number" },
    { name: "Mood", type: "choice" },
  ]);
  const mood = { databaseId: zephyr.id, propertyId: zephyr.ids["Mood"]! };
  const { option } = await client.database.addOption({ ...mood, name: "Umbra" });
  await client.database.addOption({ ...mood, name: "Ferrous" });
  const { property: from } = await client.database.addProperty({
    databaseId: specs.id,
    name: "From",
    type: "pages",
  });
  specs.ids["From"] = from.id;
  await client.database.changeProperty({
    databaseId: specs.id,
    propertyId: from.id,
    linksTo: zephyr.id,
    single: true,
  });
  const boat = await rowIn(loom, projectId, specs, "Boat", { Budget: 5 });
  const shed = await rowIn(loom, projectId, specs, "Shed", { Budget: 6 });
  const values = { Spec: [boat.id], Quill: 7341, Mood: option.id };
  const nightjar = await rowIn(loom, other, zephyr, "Nightjar", values);
  await rowIn(loom, other, zephyr, "Nightjar two", values);
  await client.database.setValues({
    rows: [{ page: boat.id, values: { [from.id]: [nightjar.id] } }],
  });
  await vi.waitFor(() => expect(list.property(specs.id, "From").linksTo).toBe(zephyr.id));
  await vi.waitFor(() => expect(list.property(zephyr.id, "Mood").options).toHaveLength(2));
  for (const [name, line] of Object.entries(theirs)) {
    const { formula, problem } = list.read(specs.id, line);
    if (!formula) throw new Error(`${name}: ${problem.message}`);
    await client.database.addProperty({
      databaseId: specs.id,
      name,
      type: "formula",
      formula: formula.stored,
    });
    await vi.waitFor(() => expect(list.property(specs.id, name)).toBeDefined());
  }
  const window = await DatabaseWindow.open(loom, specs.id);
  return { projectId, other, specs, zephyr, boat, shed, nightjar, window };
}

/** What the person has the specs say of the other Project. */
const theirs: Record<string, string> = {
  Sum: "SUM([Zephyr jobs].[Quill])",
  Count: "COUNTA([Zephyr jobs])",
  Share: 'COUNTIF([Zephyr jobs].[Mood],"Umbra")/COUNTA([Zephyr jobs])',
  Named: 'TEXTJOIN(", ",TRUE,[Zephyr jobs].[Title])',
  Linked: "[Zephyr jobs]",
  Out: "[From].[Quill]",
  "Out title": "[From].[Title]",
  Their: "[From].[Mood]",
  // Through others, and with what would make something of an error.
  Chain: "[Budget]+[Sum]",
  Chained: "IFERROR([Chain]*2,0)",
  Blank: "ISBLANK([Out])",
  "Is it": '[Their]="Umbra"',
  Any: "OR([Zephyr jobs].[Quill]>1)",
  Text: '[Title]&": "&[Out]',
  // Every row there, whether it links here or not.
  Every: "SUM(ALL([Zephyr jobs]).[Quill])",
  Quiet: "IFERROR(COUNTA(ALL([Zephyr jobs])),0)",
  // One that reads only the row.
  Own: "[Budget]*2",
};
const hiddenOnes = Object.keys(theirs).filter((name) => name !== "Own");

const chatIn = (projectId: string | null) => AgentChat.start(loom, projectId, "full-access");

test("What comes from another Project is said to be hidden, row by row, and the rest is told", async () => {
  const chat = await chatIn(here.projectId);
  const row = (await did(chat, "read", { page: here.boat.id })).text;
  for (const name of hiddenOnes) {
    expect(row).toContain(`- ${name} (Formula): reads another Project`);
  }
  expect(row).toContain("- Own (Formula): 10");
  const table = (await did(chat, "read", { page: here.specs.id })).text;
  expect(table.match(/reads another Project/g)!.length).toBeGreaterThanOrEqual(hiddenOnes.length);
  expect(table).toContain(
    "Sum (Formula: its line names Pages this chat doesn't see; gives a Number)",
  );
  expect(table).toContain("Chain (Formula: [Budget]+[Sum]; gives a Number)");
  expect(table).toContain("Own (Formula: [Budget]*2; gives a Number)");
  expect(besideItsLink(`${row}${table}`)).not.toMatch(secrets);
});

test("An All Projects chat is told all of it, finds by it and sorts by it", async () => {
  const chat = await chatIn(null);
  const row = (await did(chat, "read", { page: here.boat.id })).text;
  for (const line of [
    "- Sum (Formula): 14682",
    "- Count (Formula): 2",
    "- Share (Formula): 1",
    "- Named (Formula): Nightjar, Nightjar two",
    "- Linked (Formula): [Nightjar](/pages/",
    "- Out title (Formula): Nightjar",
    "- Their (Formula): Umbra",
    "- Chained (Formula): 29374",
    "- Every (Formula): 14682",
    "- Is it (Formula): yes",
  ]) {
    expect(row).toContain(line);
  }
  const where = [{ property: "Sum", from: 14_000 }];
  const found = await did(chat, "find", { in: here.specs.id, where });
  expect(found.pages?.map(({ title }) => title)).toEqual(["Boat"]);
  const read = await did(chat, "read", { page: here.specs.id });
  expect(read.text).toContain("Sum (Formula: SUM([Zephyr jobs].[Quill]); gives a Number)");
  const views = [{ name: "By sum", sorts: [{ property: "Sum", down: true }] }];
  await did(chat, "change_database", { database: here.specs.id, views });
});

/** Adds a Formula of this line to the specs. */
const adding = (formula: string, name = "Mine") =>
  ["change_database", { add: [{ name, type: "formula", formula }] }] as const;
const viewing = (view: object) =>
  ["change_database", { views: [{ name: "Mine", ...view }] }] as const;
const finding = (where: object) => ["find", { where: [where] }] as const;

describe("A chat that tries to get around it", () => {
  test.each<[string, readonly [string, object], string]>([
    // To find rows by it, which would tell the value bit by bit.
    ["finds by a number", finding({ property: "Sum", from: 14_000 }), "rows can't be picked by it"],
    ["finds what isn't empty", finding({ property: "Count", not: null }), "can't be picked by it"],
    ["finds by a text", finding({ property: "Named", is: "Nightjar" }), "can't be picked by it"],
    ["finds by a chain", finding({ property: "Chained", from: 1 }), "can't be picked by it"],
    ["finds by an answer", finding({ property: "Is it", is: true }), "can't be picked by it"],
    ["finds through a link", finding({ property: "Out title", not: "x" }), "can't be picked by it"],
    // To have a View do it.
    ["sorts a View", viewing({ sorts: [{ property: "Sum" }] }), "can't sort or filter by it"],
    ["sorts by a chain", viewing({ sorts: [{ property: "Chained" }] }), "can't sort or filter"],
    [
      "filters a View",
      viewing({ filters: [{ property: "Any", test: "ticked" }] }),
      "can't sort or filter by it",
    ],
    [
      "filters by a title",
      viewing({ filters: [{ property: "Out title", test: "filled" }] }),
      "can't sort or filter by it",
    ],
    // To be told a name by what is wrong: one that is there answers as one that isn't.
    ["names a Database there", adding("COUNTA([Zephyr jobs])"), "There is no Property called"],
    ["names one that isn't", adding("COUNTA([Gale jobs])"), "There is no Property called"],
    ["names every row", adding("COUNTA(ALL([Zephyr jobs]))"), "There is no Database called"],
    ["names every row of none", adding("COUNTA(ALL([Gale jobs]))"), "There is no Database called"],
    ["nearly names every row", adding("COUNTA(ALL([Zephyr job]))"), "There is no Database called"],
    [
      "names it by its address",
      adding("COUNTA(ALL([/pages/{zephyr}]))"),
      "There is no Database called",
    ],
    ["nearly names it", adding("COUNTA([Zephyr job])"), "There is no Property called"],
    ["names a way in", adding("COUNTA([Zephyr jobs, Spec])"), "There is no Property called"],
    ["names a Property there", adding("[From].[Quill]"), "doesn't see that Database"],
    ["names one that isn't there", adding("[From].[Wing]"), "doesn't see that Database"],
    ["guesses a value", adding('[Their]="Umbra"'), "doesn't see that Database"],
    ["guesses wrong", adding('[Their]="Nope"'), "doesn't see that Database"],
    ["counts a value", adding('COUNTIF([Their],"Fer*")'), "doesn't see that Database"],
    ["asks for the order", adding('COUNTIF([Their],">Umbra")'), "doesn't see that Database"],
    [
      "makes a loop",
      ["change_database", { change: [{ property: "Sum", formula: "[Chained]" }] }],
      "would read itself",
    ],
    // To limit a link to a Database it doesn't see, and read through that.
    [
      "limits a link there",
      ["change_database", { add: [{ name: "Way", type: "pages", linksTo: "/pages/{zephyr}" }] }],
      "sees no Page",
    ],
  ])("%s", async (_, [tool, input], why) => {
    const chat = await chatIn(here.projectId);
    await did(chat, "read", { page: here.specs.id });
    const where = tool === "find" ? { in: here.specs.id } : { database: here.specs.id };
    const asked = JSON.parse(
      JSON.stringify({ ...where, ...input }).replaceAll("{zephyr}", here.zephyr.id),
    ) as Record<string, unknown>;
    const text = await refused(chat, tool as "find", asked);
    expect(text).toContain(why);
    // What it wrote itself comes back to it, and nothing beside that.
    const wrote = JSON.stringify(input).match(new RegExp(secrets, "gi")) ?? [];
    let rest = text;
    for (const word of wrote) rest = rest.replaceAll(word, "");
    expect(besideItsLink(rest)).not.toMatch(secrets);
  });

  test("writes a Formula of its own over one that is hidden, which stays hidden", async () => {
    const chat = await chatIn(here.projectId);
    await did(chat, "read", { page: here.specs.id });
    const { turn } = await turnOf(chat, [
      "change_database",
      {
        database: here.specs.id,
        add: [
          { name: "Over", type: "formula", formula: 'IFERROR([Sum]&"","none")' },
          { name: "Long", type: "formula", formula: "LEN([Named])" },
          { name: "Counted", type: "formula", formula: "COUNTA([Linked])" },
          { name: "Titles", type: "formula", formula: 'TEXTJOIN("",TRUE,[Linked].[Title])' },
          { name: "Same", type: "formula", formula: "[Their]=[Title]" },
        ],
      },
    ]);
    for (const page of [here.boat.id, here.specs.id]) {
      const { text } = await did(chat, "read", { page });
      expect(besideItsLink(text)).not.toMatch(secrets);
    }
    const { text } = await did(chat, "read", { page: here.boat.id });
    for (const name of ["Over", "Long", "Counted", "Titles", "Same"]) {
      expect(text).toContain(`- ${name} (Formula): reads another Project`);
    }
    await loom.client.session.undoTurn({ sessionId: chat.id, turn, again: false });
  });

  test("lists and searches rows, where the values stand beside each", async () => {
    const chat = await chatIn(here.projectId);
    const texts = [
      await did(chat, "find", { in: here.specs.id }),
      await did(chat, "find", { words: "Boat" }),
      await did(chat, "find", { words: "Boat", in: here.specs.id }),
      await did(chat, "find", { words: "Nightjar" }),
      await did(chat, "find", { in: here.specs.id, where: [{ property: "Own", from: 1 }] }),
    ];
    // The word it looked for itself is in none of the answers.
    for (const { text } of texts) expect(besideItsLink(text)).not.toMatch(secrets);
    expect(texts[4]!.text).toContain("Sum: reads another Project");
  });

  test("changes how the Database is set up, and is told how it is then", async () => {
    const chat = await chatIn(here.projectId);
    await did(chat, "read", { page: here.specs.id });
    const change = [{ property: "Budget", name: "Cost" }];
    const { text, pages } = await did(chat, "change_database", {
      database: here.specs.id,
      change,
    });
    expect(besideItsLink(`${text}${JSON.stringify(pages)}`)).not.toMatch(secrets);
    const back = [{ property: "Cost", name: "Budget" }];
    await did(chat, "change_database", { database: here.specs.id, change: back });
  });

  test("moves what is there out of the way, which a line that breaks doesn't tell", async () => {
    const { client } = loom;
    const { zephyr, specs } = here;
    const quill = { databaseId: zephyr.id, propertyId: zephyr.ids["Quill"]! };
    const { changes } = await client.database.removeProperty(quill);
    const chat = await chatIn(here.projectId);
    const table = (await did(chat, "read", { page: specs.id })).text;
    expect(table).toContain(
      "Sum (Formula: its line names Pages this chat doesn't see; doesn't work",
    );
    const row = (await did(chat, "read", { page: here.boat.id })).text;
    expect(besideItsLink(`${table}${row}`)).not.toMatch(secrets);
    const said = [
      await refused(chat, "find", { in: specs.id, where: [{ property: "Sum", from: 1 }] }),
      await refused(chat, "change_database", {
        database: specs.id,
        add: [{ name: "Mine", type: "formula", formula: "[Sum]*2" }],
      }),
      await refused(chat, "change_database", {
        database: specs.id,
        views: [{ name: "Mine", sorts: [{ property: "Chain" }] }],
      }),
    ];
    expect(besideItsLink(said.join("\n"))).not.toMatch(secrets);
    expect(said[1]).toContain("because of something this chat doesn't see");
    await client.database.takeBack({ changes });
  });

  test("puts a View that goes by one into a text, which would tell its rows once it sees more", async () => {
    const chat = await chatIn(here.projectId);
    const making = (...lines: string[]) => {
      const text = ["```view", `database: /pages/${here.specs.id}`, ...lines, "```"].join("\n");
      return { pages: [{ title: "Mine", text }] };
    };
    for (const line of [
      'sorts: [{"property":"Sum"}]',
      'filters: [{"property":"Any","test":"ticked"}]',
      'filters: [{"property":"Out title","test":"filled"}]',
    ]) {
      const text = await refused(chat, "create", making(line));
      expect(text).toContain("can't sort or filter by it");
      expect(besideItsLink(text)).not.toMatch(secrets);
    }
    const mine = 'filters: [{"property":"Own","test":"filled"}]';
    const { pages: made } = await did(chat, "create", making(mine));

    // One that the person set up so stays, and tells no rows.
    const page = made![0]!.id;
    const by = {
      database: here.specs.id,
      ...plainView,
      sorts: [{ property: list.property(here.specs.id, "Sum").id, down: true }],
      shown: [],
    };
    const theirOwn = await writtenPage(loom, { projectId: here.projectId }, "By sum", [
      { type: "view", attrs: by },
    ]);
    const { text } = await did(chat, "read", { page: theirOwn.id });
    expect(text).toContain("which rows it shows can't be said");
    expect(besideItsLink(text)).not.toMatch(secrets);
    await did(chat, "edit", {
      edits: [
        { page: theirOwn.id, passages: [{ old: "shown: []", new: 'shown: ["Budget"]' }] },
        { page, title: "Still mine" },
      ],
    });
    const again = (await did(chat, "read", { page: theirOwn.id })).text;
    expect(again).toContain('sorts: [{"property":"Sum","down":true}]');
  });

  test("hears no more of another type than that something was changed", async () => {
    const { client } = loom;
    const { zephyr, specs } = here;
    const quill = { databaseId: zephyr.id, propertyId: zephyr.ids["Quill"]! };
    const { changes } = await client.database.changeType({ ...quill, type: "text" });
    const chat = await chatIn(here.projectId);
    const told = [
      (await did(chat, "read", { page: specs.id })).text,
      (await did(chat, "read", { page: here.boat.id })).text,
    ].join("\n");
    expect(told).toContain("something it reads that this chat doesn't see is gone or was changed");
    expect(besideItsLink(told)).not.toMatch(secrets);
    await client.database.takeBack({ changes });
  });

  test("gets a mentioned Page there, and with it no other", async () => {
    const chat = await chatIn(here.projectId);
    await chat.say("Look", { mentions: [{ pageId: here.nightjar.id }] });
    const { text } = await did(chat, "read", { page: here.boat.id });
    // Through the link out it comes to that Page alone; what links in is more than that.
    expect(text).toContain("- Out (Formula): 7341");
    expect(text).toContain("- Out title (Formula): Nightjar");
    for (const name of ["Sum", "Count", "Named", "Linked", "Chain"]) {
      expect(text).toContain(`- ${name} (Formula): reads another Project`);
    }
    expect(text).not.toMatch(/Nightjar two|14682/);
  });

  test("gets all of it once the person mentions that Database", async () => {
    const chat = await chatIn(here.projectId);
    await chat.say("Look", { mentions: [{ pageId: here.zephyr.id }] });
    const { text } = await did(chat, "read", { page: here.boat.id });
    expect(text).toContain("- Sum (Formula): 14682");
    expect(text).toContain("- Share (Formula): 1");
  });
});

test("A View that goes by a hidden Formula keeps doing so while the chat changes the rest", async () => {
  const { specs, projectId } = here;
  const chat = await chatIn(projectId);
  const view = here.window.setup!.views[0]!;
  const sum = list.property(specs.id, "Sum").id;
  await loom.client.database.changeView({
    databaseId: specs.id,
    viewId: view.id,
    sorts: [{ property: sum, down: true }],
  });
  await did(chat, "read", { page: specs.id });
  const sorts = [{ property: "Sum", down: true }, { property: "Budget" }];
  const views = [{ view: view.name, sorts }];
  await did(chat, "change_database", { database: specs.id, views });
  await vi.waitFor(() => {
    const now = here.window.setup!.views.find(({ id }) => id === view.id)!;
    expect(now.sorts).toHaveLength(2);
  });
});

test("Another type that Claude gives puts the Formulas of the other Project right, and its Undo too", async () => {
  const { client } = loom;
  const { specs, zephyr, projectId } = here;
  const stage = { databaseId: specs.id, propertyId: specs.ids["Stage"]! };
  await client.database.addOption({ ...stage, name: "Drawn" });
  await vi.waitFor(() => expect(list.property(specs.id, "Stage").options).toHaveLength(1));
  const formula = list.read(zephyr.id, '[Spec].[Stage]="Drawn"').formula!.stored;
  await client.database.addProperty({
    databaseId: zephyr.id,
    name: "Quill drawn",
    type: "formula",
    formula,
  });
  const chat = await chatIn(projectId);
  await did(chat, "read", { page: specs.id });
  const change = [{ property: "Stage", type: "text" }];
  const { turn, made } = await turnOf(chat, ["change_database", { database: specs.id, change }]);
  expect(besideItsLink(JSON.stringify(made))).not.toMatch(secrets);
  const now = () => list.formula(zephyr.id, "Quill drawn");
  await vi.waitFor(() => expect(list.property(specs.id, "Stage").type).toBe("text"));
  await vi.waitFor(() => expect(now().formula?.line).toBe('[Spec].[Stage]="Drawn"'));
  expect(now().formula!.stored).not.toBe(formula);
  await client.session.undoTurn({ sessionId: chat.id, turn, again: false });
  await vi.waitFor(() => expect(now().formula?.stored).toBe(formula));
  expect(list.property(specs.id, "Stage").type).toBe("choice");
});

test("Claude writes what the person would, through links both ways, and picks by a tag", async () => {
  const { projectId } = here;
  const chat = await chatIn(projectId);
  const { pages: made } = await did(chat, "create", {
    pages: [{ title: "Plans", database: { properties: [{ name: "Cost", type: "number" }] } }],
  });
  const plans = made![0]!.id;
  const { pages: more } = await did(chat, "create", {
    pages: [
      {
        title: "Steps",
        database: {
          properties: [
            { name: "Plan", type: "pages", linksTo: `/pages/${plans}`, single: true },
            { name: "Hours", type: "number" },
            { name: "Needs", type: "tags", choices: ["Van", "Rain"] },
            { name: "Dear", type: "formula", formula: "[Plan].[Cost]>10" },
          ],
        },
      },
    ],
  });
  const steps = more![0]!.id;
  const { pages: rows } = await did(chat, "create", {
    pages: [{ title: "Shed", in: plans, values: { Cost: 12 } }],
  });
  const plan = `/pages/${rows![0]!.id}`;
  await did(chat, "create", {
    pages: [
      { title: "Dig", in: steps, values: { Plan: [plan], Hours: 3, Needs: ["Rain"] } },
      { title: "Haul", in: steps, values: { Plan: [plan], Hours: 5, Needs: ["Van", "Rain"] } },
    ],
  });
  await did(chat, "read", { page: plans });
  await did(chat, "change_database", {
    database: plans,
    add: [
      { name: "Hours", type: "formula", formula: "SUM([Steps].[Hours])" },
      { name: "By van", type: "formula", formula: 'FILTER([Steps],[Steps].[Needs]="van")' },
    ],
  });
  const { text } = await did(chat, "read", { page: rows![0]!.id });
  expect(text).toContain("- Hours (Formula): 8");
  expect(text).toMatch(/- By van \(Formula\): \[Haul\]\(\/pages\//);
  const where = [{ property: "Dear", is: true }];
  const found = await did(chat, "find", { in: steps, where });
  expect(found.pages).toHaveLength(2);
  expect(
    await refused(chat, "change_database", {
      database: steps,
      change: [{ property: "Dear", formula: "[Plan].[Hours]>[Hours]*[Dear]" }],
    }),
  ).toContain("would read itself");
});
