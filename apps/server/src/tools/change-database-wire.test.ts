// Claude, and Databases with Choices, Tags, a Status, links to Pages and web
// addresses, over the wire: it sets them up with Create and Change a Database, fills
// them in, is told which values there are, and all of a turn is undone.

import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  rowsIn,
  type LoomToolInput,
  type LoomToolName,
  type Page,
  type StoredValue,
} from "@loom/contract";
import { optionsOf } from "@loom/databases";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { did, refused, turnOf } from "../testing/claude-calls.ts";
import { DatabaseWindow } from "../testing/database-window.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { writtenPage } from "../testing/written-page.ts";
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

async function pages(): Promise<Page[]> {
  for await (const { type, data } of await loom.client.page.list()) {
    if (type === "snapshot") return data;
  }
  throw new Error("The stream ended");
}

type Changes = Omit<LoomToolInput<"change_database">, "database">;

const setUp: LoomToolInput<"create">["pages"][number]["database"] = {
  properties: [
    { name: "Wood", type: "choice", choices: ["Oak", "Ash"] },
    { name: "Needs", type: "tags", choices: ["Varnish", "Screws", "Rope"] },
    { name: "State", type: "status", statuses: { doing: ["Sawing", "Drying"] } },
    { name: "Plans", type: "pages" },
    { name: "Shop", type: "web" },
  ],
};

/** A Project with a chat that made a Database of all five types, a Page to link to, and a window. */
async function yard(name: string, rows: readonly { title: string; values?: object }[] = []) {
  const { id: projectId } = await loom.client.project.add({ name });
  const chat = await AgentChat.start(loom, projectId, "full-access");
  const plan = await writtenPage(loom, { projectId }, "Plan");
  const { pages: made } = await did(chat, "create", {
    pages: [{ title: "Boats", database: setUp }],
  });
  const database = made![0]!;
  if (rows.length > 0) {
    await did(chat, "create", { pages: rows.map((row) => ({ ...row, in: database.id })) });
  }
  const window = await DatabaseWindow.open(loom, database.id);
  const property = (called: string) =>
    window.setup!.properties.find((each) => each.name === called)!;
  return {
    projectId,
    chat,
    plan,
    database,
    made: made![0]!,
    window,
    rows: rowsIn(await pages(), database),
    property,
    /** What a Property's values are called, in order. */
    values: (called: string) => optionsOf(property(called)).map((option) => option.name),
    /** What a row holds, with the values of Choices, Tags and Statuses by name. */
    holds: (row: Pick<Page, "id">) =>
      Object.fromEntries(
        Object.entries(window.holds(row)).map(([called, value]) => {
          const options = property(called).options;
          const nameOf = (id: unknown) => options?.find((each) => each.id === id)?.name ?? id;
          return [called, Array.isArray(value) ? value.map(nameOf) : nameOf(value)];
        }),
      ),
    call: (changes: Changes): ["change_database", LoomToolInput<"change_database">] => [
      "change_database",
      { database: database.id, ...changes },
    ],
    person: (row: Pick<Page, "id">, called: string, value: StoredValue | null) =>
      loom.client.database.setValues({
        rows: [{ page: row.id, values: { [property(called).id]: value } }],
      }),
  };
}

test("Claude sets up all five types, fills them in, and reads and finds what they hold", async () => {
  const { chat, plan, database, made, values, window, holds } = await yard("Hull");
  expect(made.change).toMatchObject({
    properties: [
      { name: "Wood", type: "choice" },
      { name: "Needs", type: "tags" },
      { name: "State", type: "status" },
      { name: "Plans", type: "pages" },
      { name: "Shop", type: "web" },
    ],
  });
  expect(values("Needs")).toEqual(["Varnish", "Screws", "Rope"]);
  expect(values("State")).toEqual(["To do", "Sawing", "Drying", "Done"]);

  const filled = await did(chat, "create", {
    pages: [
      {
        title: "Skiff",
        in: database.id,
        values: {
          Wood: "oak",
          Needs: ["Rope", "varnish"],
          State: "Sawing",
          Plans: `/pages/${plan.id}`,
          Shop: "boats.example/oak",
        },
      },
      { title: "Punt", in: database.id, values: { Needs: "Screws", Plans: [plan.id] } },
      { title: "Raft", in: database.id },
    ],
  });
  expect(filled.pages![0]!.change).toMatchObject({
    values: [
      { property: "Wood", type: "choice", value: "Oak" },
      { property: "Needs", type: "tags", value: "Varnish, Rope" },
      { property: "State", type: "status", value: "Sawing" },
      { property: "Plans", type: "pages", value: "Plan" },
      { property: "Shop", type: "web", value: "boats.example/oak" },
    ],
  });
  const [skiff, punt, raft] = rowsIn(await pages(), database) as [Page, Page, Page];
  await vi.waitFor(() => expect(holds(raft)).toEqual({ State: "To do" }));
  expect(holds(skiff)).toMatchObject({ Wood: "Oak", Needs: ["Rope", "Varnish"], State: "Sawing" });
  expect(window.holds(punt)).toMatchObject({ Plans: [plan.id] });

  const table = await did(chat, "read", { page: database.id });
  expect(table.text).toContain(
    "Properties: Wood (Choice; Oak, Ash), Needs (Tags; Varnish, Screws, Rope), State (Status; todo: To do; doing: Sawing, Drying; done: Done), Plans (Pages), Shop (Web address)",
  );
  expect(table.text).toContain(
    `| [Skiff](/pages/${skiff.id}) | Oak | Varnish, Rope | Sawing | [Plan](/pages/${plan.id}) | https://boats.example/oak |`,
  );
  const row = await did(chat, "read", { page: raft.id });
  expect(row.text).toContain("- Wood (Choice): (empty)");
  expect(row.text).toContain("- State (Status): To do");

  const found = async (...where: object[]) =>
    (await did(chat, "find", { in: database.id, where })).pages!.map(({ title }) => title);
  expect(await found({ property: "Wood", is: "Oak" })).toEqual(["Skiff"]);
  expect(await found({ property: "Wood", not: "Oak" })).toEqual(["Punt", "Raft"]);
  expect(await found({ property: "Needs", is: "Rope" })).toEqual(["Skiff"]);
  expect(await found({ property: "Needs", is: ["Rope", "Screws"] })).toEqual([]);
  expect(await found({ property: "Plans", is: plan.id })).toEqual(["Skiff", "Punt"]);
  expect(await found({ property: "State", not: "To do" })).toEqual(["Skiff"]);
  // A row is found by the words of its values too.
  const words = await did(chat, "find", { words: "varnish" });
  expect(words.pages!.map(({ title }) => title)).toEqual(["Skiff"]);
});

test("a value that isn't there is answered with those that are, and a Task keeps a status", async () => {
  const { chat, plan, rows, window, person, holds } = await yard("Keel", [
    { title: "Skiff", values: { Wood: "Oak", Needs: ["Rope"] } },
  ]);
  const skiff = rows[0]!;
  const edit = (values: object): [LoomToolName, Record<string, unknown>] => [
    "edit",
    { edits: [{ page: skiff.id, values }] },
  ];
  expect(await refused(chat, ...edit({ Wood: "Teak" }))).toMatch(
    /no such value\. It has these; change_database adds others\.\n<page-content-.*>\nWood: Oak, Ash\n/,
  );
  expect(await refused(chat, ...edit({ Needs: ["Rope", "Glue"] }))).toContain(
    "Needs: Varnish, Screws, Rope",
  );
  expect(await refused(chat, ...edit({ State: "Later" }))).toContain(
    "State: todo: To do; doing: Sawing, Drying; done: Done",
  );
  expect(await refused(chat, ...edit({ State: null }))).toContain("A Task always has a status");
  expect(await refused(chat, ...edit({ Shop: "the shop" }))).toContain("This isn't a web address.");
  expect(await refused(chat, ...edit({ Plans: "Plan" }))).toContain("That isn't a Page's address");
  expect(holds(skiff)).toEqual({ Wood: "Oak", Needs: ["Rope"], State: "To do" });

  // Tags are given whole, and null empties them.
  await did(chat, ...edit({ Needs: ["Screws", "Rope"], Wood: null, State: "done" }));
  await vi.waitFor(() =>
    expect(holds(skiff)).toEqual({ Needs: ["Screws", "Rope"], State: "Done" }),
  );

  // A link the person made to a Page of another Project stays when Claude adds one.
  const other = await loom.client.project.add({ name: "Keel's other" });
  const theirs = await writtenPage(loom, { projectId: other.id }, "Theirs");
  await person(skiff, "Plans", [theirs.id]);
  const read = await did(chat, "read", { page: skiff.id });
  expect(read.text).toContain(`- Plans (Pages): [Theirs](/pages/${theirs.id})`);
  await did(chat, ...edit({ Plans: [theirs.id, plan.id] }));
  await vi.waitFor(() =>
    expect(window.holds(skiff)).toMatchObject({ Plans: [theirs.id, plan.id] }),
  );
  await did(chat, ...edit({ Plans: null }));
  expect(await refused(chat, ...edit({ Plans: [theirs.id] }))).toContain("sees no Page");
});

test("Change a Database adds and renames Properties and values, and the chat is told each", async () => {
  const { chat, database, rows, window, values, holds, call } = await yard("Mast", [
    { title: "Skiff", values: { Wood: "Oak", State: "Drying" } },
    { title: "Punt", values: { State: "Drying" } },
  ]);
  const [skiff, punt] = rows as [Page, Page];
  // The last value of a part stays, and then nothing of the call is done.
  const tooFar = call({
    change: [
      { property: "wood", name: "Timber" },
      {
        property: "State",
        choices: [
          { choice: "Sawing", part: "todo" },
          { choice: "Drying", delete: true },
        ],
      },
    ],
  });
  expect(await refused(chat, ...tooFar)).toContain("Each part of a Status keeps at least one.");
  expect(values("State")).toEqual(["To do", "Sawing", "Drying", "Done"]);
  expect(window.names[0]).toBe("Wood");

  const answer = await did(
    chat,
    ...call({
      change: [
        {
          property: "wood",
          name: "Timber",
          choices: [
            { name: "Larch", before: "Ash" },
            { choice: "Oak", name: "Old oak" },
          ],
        },
        {
          property: "State",
          choices: [
            { name: "Waiting", part: "todo" },
            { choice: "Waiting", before: "To do" },
            { choice: "Drying", delete: true },
          ],
        },
      ],
      add: [{ name: "Length", type: "number" }],
    }),
  );
  await vi.waitFor(() => expect(values("Timber")).toEqual(["Old oak", "Larch", "Ash"]));
  expect(values("State")).toEqual(["Waiting", "To do", "Sawing", "Done"]);
  expect(holds(skiff)).toEqual({ Timber: "Old oak", State: "Sawing" });
  expect(holds(punt)).toEqual({ State: "Sawing" });
  // The one View shows what Claude added, or nobody would see it.
  expect(window.setup!.views[0]!.shown.at(-1)).toBe(window.setup!.properties.at(-1)!.id);
  expect(answer.pages).toEqual([
    {
      id: database.id,
      title: "Boats",
      change: {
        type: "setup",
        did: [
          "Renamed Wood to Timber",
          "Added Larch to Timber",
          "Put the values of Timber in order",
          "Renamed Oak to Old oak in Timber",
          "Added Waiting to State",
          "Put the values of State in order",
          "Deleted Drying from State, which 2 rows had",
          "Added Length",
        ],
      },
    },
  ]);
  expect(answer.text).toContain("Timber (Choice; Old oak, Larch, Ash)");
  // It knows what its call did, to the rows too.
  await did(chat, "edit", {
    edits: [{ page: punt.id, values: { Length: 4, State: "Waiting", Timber: "Larch" } }],
  });
  const again = await did(chat, ...call({ change: [{ property: "Timber", name: "Timber" }] }));
  expect(again.text).toContain("It was so already.");
});

test("Claude gives values colours, and reads which have one", async () => {
  const { chat, window, call } = await yard("Paint");
  const answer = await did(
    chat,
    ...call({
      change: [
        {
          property: "Wood",
          choices: [
            { choice: "Oak", colour: "orange" },
            { name: "Larch", colour: "red" },
          ],
        },
      ],
      add: [
        { name: "Size", type: "choice", choices: ["Small", { name: "Large", colour: "blue" }] },
      ],
    }),
  );
  expect(answer.text).toContain("Oak, Ash, Larch; colors: Oak is orange, Larch is red");
  expect(answer.pages![0]!.change).toMatchObject({
    did: ["Changed the colors of the values of Wood", "Added Larch to Wood", "Added Size"],
  });
  await vi.waitFor(() =>
    expect(
      window.setup!.properties.at(-1)!.options!.map(({ name, colour }) => [name, colour]),
    ).toEqual([
      ["Small", undefined],
      ["Large", "blue"],
    ]),
  );
  await did(
    chat,
    ...call({ change: [{ property: "Wood", choices: [{ choice: "Oak", colour: null }] }] }),
  );
  expect(
    await refused(
      chat,
      ...call({ change: [{ property: "State", choices: [{ choice: "Sawing", colour: "red" }] }] }),
    ),
  ).toContain("Only the values of a Choice or of Tags can be given a color.");
});

test("what a Pages Property links to can be limited once every link fits", async () => {
  const { chat, plan, database, rows, property, call } = await yard("Rudder", [
    { title: "Skiff" },
    { title: "Punt" },
  ]);
  const [skiff, punt] = rows as [Page, Page];
  const link = (values: object) =>
    ["edit", { edits: [{ page: skiff.id, values }] }] as [LoomToolName, Record<string, unknown>];
  await did(chat, ...link({ Plans: [plan.id, punt.id] }));
  const limit = call({ change: [{ property: "Plans", linksTo: database.id, single: true }] });
  expect(await refused(chat, ...limit)).toContain("Nothing was changed");
  expect(property("Plans")).not.toHaveProperty("linksTo", database.id);
  await did(chat, ...link({ Plans: punt.id }));
  const limited = await did(chat, ...limit);
  expect(limited.pages![0]!.change).toEqual({
    type: "setup",
    did: ["Plans links only to Boats", "Plans links to one Page"],
  });
  expect(limited.text).toContain(
    `Plans (Pages; only from [Boats](/pages/${database.id}); one at most)`,
  );
  expect(await refused(chat, ...link({ Plans: plan.id }))).toContain("Nothing was changed");
  expect(await refused(chat, ...link({ Plans: [punt.id, skiff.id] }))).toContain(
    "links to one Page at most",
  );
  expect(
    await refused(chat, ...call({ change: [{ property: "Plans", linksTo: plan.id }] })),
  ).toContain("the address of a Database");
});

test("a call that changes one part of a Database leaves what was changed elsewhere unread", async () => {
  const { chat, database, property, window, call } = await yard("Keel");
  const person = (name: string, to: string) =>
    loom.client.database.changeProperty({
      databaseId: database.id,
      propertyId: property(name).id,
      name: to,
    });
  await person("Wood", "Timber");
  await vi.waitFor(() => expect(window.names[0]).toBe("Timber"));

  const other = await did(chat, ...call({ change: [{ property: "Shop", name: "Store" }] }));
  expect(other.text).toContain("Something else of it was changed since you read it");
  const timber = call({ change: [{ property: "Timber", name: "Plank" }] });
  expect(await refused(chat, ...timber)).toContain("changed since you read it");
  // What its own call did, it knows.
  const own = await did(chat, ...call({ change: [{ property: "Store", name: "Shop" }] }));
  expect(own.text).toContain("Something else of it was changed since you read it");

  await did(chat, "read", { page: database.id });
  expect((await did(chat, ...timber)).text).toContain("All else is set up as you know it");
});

test("a View the person changed stays theirs in a call that also adds a Property to it", async () => {
  const { chat, database, window, call } = await yard("Stem");
  const [view] = window.setup!.views;
  await loom.client.database.changeView({
    databaseId: database.id,
    viewId: view!.id,
    match: "any",
  });
  const both = call({
    add: [{ name: "Length", type: "number" }],
    views: [{ view: view!.name, match: "all" }],
  });
  expect(await refused(chat, ...both)).toContain("One of these Views was changed since");
});

test("what a call did to the due date itself is no news to the rest of it", async () => {
  const { chat, window, call } = await yard("Boom");
  const dates = [
    { name: "Due", type: "date" },
    { name: "Until", type: "date" },
  ] as const;
  await did(chat, ...call({ add: [...dates], dueDate: "Due" }));
  await did(chat, ...call({ change: [{ property: "Due", delete: true }], dueDate: "Until" }));
  await vi.waitFor(() =>
    expect(window.setup!.dueDate).toBe(
      window.setup!.properties.find(({ name }) => name === "Until")!.id,
    ),
  );
});

test("Change a Database is refused for what was changed since, and for what can't be", async () => {
  const { chat, plan, database, property, window, call } = await yard("Tiller");
  const refusal = async (changes: Changes) => refused(chat, ...call(changes));
  await loom.client.database.changeProperty({
    databaseId: database.id,
    propertyId: property("Wood").id,
    name: "Timber",
  });
  await vi.waitFor(() => expect(window.names[0]).toBe("Timber"));
  expect(await refusal({ change: [{ property: "Timber", name: "Wood" }] })).toContain(
    "changed since you read it",
  );
  await did(chat, "read", { page: database.id });
  await did(chat, ...call({ change: [{ property: "Timber", name: "Wood" }] }));

  expect(await refusal({ add: [{ name: "Stage", type: "status" }] })).toContain("one at most");
  expect(await refusal({ add: [{ name: "wood", type: "text" }] })).toContain("can't be called");
  expect(await refusal({ add: [{ name: "Size", type: "number", choices: ["L"] }] })).toContain(
    "`choices` is for a Choice or Tags",
  );
  expect(await refusal({ change: [{ property: "Color", name: "Paint" }] })).toContain(
    "- Wood (Choice)",
  );
  const onWood = (choice: object) => refusal({ change: [{ property: "Wood", choices: [choice] }] });
  expect(await onWood({ name: "OAK" })).toContain("a value of that name already");
  expect(await onWood({ choice: "Teak", delete: true })).toContain("Wood: Oak, Ash");
  expect(await onWood({ choice: "Oak", part: "done" })).toContain("Nothing was changed");
  expect(await refusal({})).toContain("Say what to change");
  expect(
    await refused(chat, "change_database", {
      database: plan.id,
      add: [{ name: "A", type: "text" }],
    }),
  ).toContain("This Page is no Database.");
});

const undo = async (chat: AgentChat, turn: string, again = false, pageIds?: string[]) =>
  (await loom.client.session.undoTurn({ sessionId: chat.id, turn, again, pageIds })).pages;

test("Undo of a turn brings back values it deleted, with the rows that had them", async () => {
  const { chat, database, rows, values, holds, call } = await yard("Boom", [
    { title: "Skiff", values: { Wood: "Oak", State: "Drying" } },
    { title: "Punt", values: { Wood: "Ash" } },
  ]);
  const [skiff, punt] = rows as [Page, Page];
  const { turn } = await turnOf(chat, [
    ...call({
      change: [
        { property: "Wood", choices: [{ choice: "Oak", delete: true }] },
        { property: "State", choices: [{ choice: "Drying", delete: true }] },
      ],
    }),
  ]);
  await vi.waitFor(() => expect(holds(skiff)).toEqual({ State: "Sawing" }));
  // Of the Database alone, and the row that lost its values comes with it.
  const undone = await undo(chat, turn, false, [database.id]);
  expect(undone.map(({ title, left }) => [title, left])).toEqual([
    ["Boats", []],
    ["Skiff", []],
  ]);
  await vi.waitFor(() => expect(holds(skiff)).toEqual({ Wood: "Oak", State: "Drying" }));
  expect(values("Wood")).toEqual(["Oak", "Ash"]);
  await undo(chat, turn, true);
  await vi.waitFor(() => expect(holds(skiff)).toEqual({ State: "Sawing" }));
  expect(holds(punt)).toEqual({ Wood: "Ash", State: "To do" });
});

test("Undo gives a value back to rows that were away when it was deleted, and names the one filled in since", async () => {
  const { projectId, chat, database, rows, values, holds, person, property, call } = await yard(
    "Keel",
    ["Skiff", "Punt", "Raft"].map((title) => ({ title, values: { Wood: "Oak", State: "Drying" } })),
  );
  const [skiff, punt, raft] = rows as [Page, Page, Page];
  const { page } = loom.client;
  await page.remove({ pageId: skiff.id });
  for (const { id } of [punt, raft]) {
    await page.move({ pageId: id, to: { in: { projectId, workspaceId: null, parentId: null } } });
  }
  const { turn } = await turnOf(chat, [
    ...call({
      change: [
        { property: "Wood", choices: [{ choice: "Oak", delete: true }] },
        { property: "State", choices: [{ choice: "Drying", delete: true }] },
      ],
    }),
  ]);
  await loom.client.trash.restore({ id: skiff.id });
  for (const { id } of [punt, raft]) {
    await page.move({
      pageId: id,
      to: { in: { projectId, workspaceId: null, parentId: database.id } },
    });
  }
  await vi.waitFor(() => {
    for (const row of rows) expect(holds(row)).toEqual({ State: "Sawing" });
  });
  await person(raft, "Wood", optionsOf(property("Wood")).find(({ name }) => name === "Ash")!.id);

  const [undone] = await undo(chat, turn);
  expect(undone!.left).toEqual([{ what: "held", property: "Wood", row: "Raft" }]);
  await vi.waitFor(() => expect(values("Wood")).toEqual(["Oak", "Ash"]));
  expect(holds(skiff)).toEqual({ Wood: "Oak", State: "Drying" });
  expect(holds(punt)).toEqual({ Wood: "Oak", State: "Drying" });
  expect(holds(raft)).toEqual({ Wood: "Ash", State: "Drying" });

  // Done again and undone once more, it is the same.
  await undo(chat, turn, true);
  await vi.waitFor(() => expect(holds(skiff)).toEqual({ State: "Sawing" }));
  await undo(chat, turn);
  await vi.waitFor(() => expect(holds(skiff)).toEqual({ Wood: "Oak", State: "Drying" }));
  expect(holds(raft)).toEqual({ Wood: "Ash", State: "Drying" });
});

test("Undo of the Database alone leaves what Claude wrote in its rows, which have an Undo of their own", async () => {
  const { chat, database, rows, holds, call } = await yard("Rudder", [
    { title: "Skiff", values: { Wood: "Oak", Shop: "example.com" } },
    { title: "Punt", values: { Wood: "Oak" } },
  ]);
  const [skiff, punt] = rows as [Page, Page];
  const { turn } = await turnOf(
    chat,
    ["read", { page: skiff.id }],
    [
      "edit",
      {
        edits: [
          {
            page: skiff.id,
            title: "Long skiff",
            passages: [{ new: "Tar it twice." }],
            values: { Shop: "example.com/tar" },
          },
        ],
      },
    ],
    [...call({ change: [{ property: "Wood", choices: [{ choice: "Oak", delete: true }] }] })],
  );
  const titles = async () => rowsIn(await pages(), database).map(({ title }) => title);
  const shown = (words: string, wood: object) =>
    vi.waitFor(async () => {
      expect(await titles()).toEqual([words, "Punt"]);
      expect(holds(skiff)).toMatchObject(wood);
    });

  // Of Punt the turn changed nothing else, so it is undone with the Database.
  const undone = await undo(chat, turn, false, [database.id]);
  expect(undone.map(({ title, left }) => [title, left])).toEqual([
    ["Boats", []],
    ["Punt", []],
  ]);
  await shown("Long skiff", { Wood: "Oak", Shop: "https://example.com/tar" });
  expect(holds(punt)).toMatchObject({ Wood: "Oak" });
  expect((await did(chat, "read", { page: skiff.id })).text).toContain("Tar it twice.");

  const [alone] = await undo(chat, turn, false, [skiff.id]);
  expect(alone!.left).toEqual([]);
  await shown("Skiff", { Wood: "Oak", Shop: "https://example.com/" });
  expect((await did(chat, "read", { page: skiff.id })).text).not.toContain("Tar it twice.");

  // Each is done again by itself too.
  await undo(chat, turn, true, [skiff.id]);
  await shown("Long skiff", { Wood: "Oak", Shop: "https://example.com/tar" });
  await undo(chat, turn, true, [database.id]);
  await vi.waitFor(() => expect(holds(skiff)).not.toHaveProperty("Wood"));
  expect(holds(punt)).not.toHaveProperty("Wood");
  expect(await titles()).toEqual(["Long skiff", "Punt"]);
  await undo(chat, turn);
  await shown("Skiff", { Wood: "Oak", Shop: "https://example.com/" });
});

test("Undo of the Database alone gives its rows back what another type had left out", async () => {
  const { chat, database, rows, holds, call } = await yard("Keel", [
    { title: "Skiff", values: { Wood: "Oak", Shop: "example.com" } },
    { title: "Punt", values: { Shop: "example.com/punt" } },
  ]);
  const [skiff, punt] = rows as [Page, Page];
  const { turn } = await turnOf(
    chat,
    ["read", { page: skiff.id }],
    ["edit", { edits: [{ page: skiff.id, title: "Long skiff" }] }],
    [...call({ change: [{ property: "Shop", type: "number", emptying: 2 }] })],
  );
  await vi.waitFor(() => expect(holds(skiff)).not.toHaveProperty("Shop"));

  await undo(chat, turn, false, [database.id]);
  await vi.waitFor(() => expect(holds(skiff)).toMatchObject({ Shop: "https://example.com/" }));
  expect(holds(punt)).toMatchObject({ Shop: "https://example.com/punt" });
  expect(rowsIn(await pages(), database).map(({ title }) => title)).toEqual(["Long skiff", "Punt"]);
});

test("Undo leaves a new value that the person picked since, and names it", async () => {
  const { chat, rows, values, holds, person, property, call } = await yard("Oar", [
    { title: "Skiff" },
  ]);
  const { turn } = await turnOf(chat, [
    ...call({ change: [{ property: "Wood", choices: [{ name: "Teak" }, { name: "Elm" }] }] }),
  ]);
  await vi.waitFor(() => expect(values("Wood")).toHaveLength(4));
  const teak = optionsOf(property("Wood")).find((option) => option.name === "Teak")!;
  await person(rows[0]!, "Wood", teak.id);
  const [undone] = await undo(chat, turn);
  expect(undone!.left).toEqual([{ what: "option", property: "Wood", option: "Teak" }]);
  await vi.waitFor(() => expect(values("Wood")).toEqual(["Oak", "Ash", "Teak"]));
  expect(holds(rows[0]!)).toMatchObject({ Wood: "Teak" });
});

test("a new Status makes every row a Task, and Undo makes them rows again", async () => {
  const { id: projectId } = await loom.client.project.add({ name: "Dock" });
  const chat = await AgentChat.start(loom, projectId, "full-access");
  const { pages: made } = await did(chat, "create", {
    pages: [{ title: "Jobs", database: { properties: [] } }],
  });
  const jobs = made![0]!;
  await did(chat, "create", {
    pages: ["Paint", "Sand"].map((title) => ({ title, in: jobs.id })),
  });
  const rows = rowsIn(await pages(), jobs);
  const window = await DatabaseWindow.open(loom, jobs.id);
  const { turn, made: changed } = await turnOf(chat, [
    "change_database",
    { database: jobs.id, add: [{ name: "State", type: "status" }] },
  ]);
  expect(changed[0]!.change).toEqual({
    type: "setup",
    did: ["Added State, so 2 rows are Tasks now"],
  });
  await vi.waitFor(() => {
    const [first] = window.setup!.properties[0]!.options!;
    expect(rows.map((row) => window.holds(row))).toEqual([
      { State: first!.id },
      { State: first!.id },
    ]);
  });
  await undo(chat, turn);
  await vi.waitFor(() => expect(window.names).toEqual([]));
});

/** A Database to which a turn has just added a Status, and what a row made in it takes. */
async function withNewStatus(name: string) {
  const { id: projectId } = await loom.client.project.add({ name });
  const chat = await AgentChat.start(loom, projectId, "full-access");
  const { pages: made } = await did(chat, "create", {
    pages: [{ title: "Jobs", database: { properties: [] } }],
  });
  const jobs = made![0]!;
  const { turn } = await turnOf(chat, [
    "change_database",
    { database: jobs.id, add: [{ name: "State", type: "status" }] },
  ]);
  const window = await DatabaseWindow.open(loom, jobs.id);
  const state = window.setup!.properties[0]!;
  const done = { [state.id]: state.options!.at(-1)!.id };
  return {
    projectId,
    chat,
    turn,
    window,
    done,
    place: { projectId, workspaceId: null, parentId: jobs.id },
  };
}

test("a new Status goes again while nobody picked one, whatever rows came meanwhile", async () => {
  const { projectId, chat, turn, window, place } = await withNewStatus("Slip");
  await loom.client.page.create({ ...place, title: "Paint" });
  const sand = await writtenPage(loom, { projectId }, "Sand");
  await loom.client.page.move({ pageId: sand.id, to: { in: place } });
  const [undone] = await undo(chat, turn);
  expect(undone!.left).toEqual([]);
  await vi.waitFor(() => expect(window.names).toEqual([]));
});

test("a new Status stays once someone picked one, in a row that was there or a new one", async () => {
  const stays = async ({ chat, turn, window }: Awaited<ReturnType<typeof withNewStatus>>) => {
    const [undone] = await undo(chat, turn);
    expect(undone!.left).toEqual([{ what: "property", property: "State" }]);
    expect(window.names).toEqual(["State"]);
  };
  const { page, database } = loom.client;
  const there = await withNewStatus("Ramp");
  const paint = await page.create({ ...there.place, title: "Paint" });
  await database.setValues({ rows: [{ page: paint.id, values: there.done }] });
  await stays(there);
  const fresh = await withNewStatus("Rail");
  await page.create({ ...fresh.place, title: "Oil", values: fresh.done });
  await stays(fresh);
});

test("Undo brings a limit back with the links that fit it, and no link that a newer one rules out", async () => {
  const { chat, plan, database, rows, window, property, call } = await yard("Stern", [
    { title: "Skiff" },
    { title: "Punt" },
  ]);
  const [skiff, punt] = rows as [Page, Page];
  const link = (...ids: string[]): [LoomToolName, Record<string, unknown>] => [
    "edit",
    { edits: [{ page: skiff.id, values: { Plans: ids } }] },
  ];
  const limits = (linksTo: string | null, single: boolean) =>
    call({ change: [{ property: "Plans", linksTo, single }] });
  await did(chat, ...link(punt.id));
  await did(chat, ...limits(database.id, true));
  const lifted = await turnOf(chat, [...limits(null, false)], link(punt.id, plan.id));
  await vi.waitFor(() => expect(window.holds(skiff)).toMatchObject({ Plans: [punt.id, plan.id] }));
  const undone = await undo(chat, lifted.turn);
  expect(undone.map(({ left }) => left)).toEqual([[], []]);
  await vi.waitFor(() =>
    expect(property("Plans")).toMatchObject({ linksTo: database.id, single: true }),
  );
  expect(window.holds(skiff)).toMatchObject({ Plans: [punt.id] });

  // The other way round: the link that the turn took out doesn't fit any more.
  await did(chat, "read", { page: database.id });
  await did(chat, ...limits(null, false));
  await did(chat, ...link(plan.id));
  const other = await turnOf(chat, link(punt.id));
  await loom.client.database.changeProperty({
    databaseId: database.id,
    propertyId: property("Plans").id,
    linksTo: database.id,
  });
  const [left] = await undo(chat, other.turn);
  expect(left!.left).toEqual([{ what: "value", property: "Plans" }]);
  expect(window.holds(skiff)).toMatchObject({ Plans: [punt.id] });
});

test("Redo of a new value alone gives it to the rows again that its Undo took it from", async () => {
  const { chat, database, window, values, holds, call } = await yard("Thwart");
  const { turn } = await turnOf(
    chat,
    [...call({ change: [{ property: "Wood", choices: [{ name: "Teak" }] }] })],
    ["create", { pages: [{ title: "Skiff", in: database.id, values: { Wood: "Teak" } }] }],
  );
  await vi.waitFor(() => expect(values("Wood")).toContain("Teak"));
  const skiff = rowsIn(await pages(), database)[0]!;
  await vi.waitFor(() => expect(holds(skiff)).toMatchObject({ Wood: "Teak" }));
  await undo(chat, turn, false, [database.id]);
  await vi.waitFor(() => expect(values("Wood")).toEqual(["Oak", "Ash"]));
  expect(window.holds(skiff)).not.toHaveProperty("Wood");
  const again = await undo(chat, turn, true, [database.id]);
  expect(again.map(({ title, left }) => [title, left])).toEqual([["Boats", []]]);
  await vi.waitFor(() => expect(holds(skiff)).toMatchObject({ Wood: "Teak" }));
  // And of all of it, with the row in the Trash meanwhile.
  await undo(chat, turn);
  await vi.waitFor(() => expect(values("Wood")).toEqual(["Oak", "Ash"]));
  await undo(chat, turn, true);
  await vi.waitFor(() => expect(holds(skiff)).toMatchObject({ Wood: "Teak" }));
});

test("Undo says so when something comes back by another name, as its own is taken meanwhile", async () => {
  const { chat, database, rows, values, holds, window, property, call } = await yard("Tiller", [
    { title: "Skiff", values: { Wood: "Oak" } },
  ]);
  await did(chat, ...call({ views: [{ name: "All boats" }] }));
  const { turn } = await turnOf(chat, [
    ...call({
      change: [{ property: "Wood", choices: [{ choice: "Oak", delete: true }] }],
      views: [{ view: "All boats", delete: true }],
    }),
  ]);
  await vi.waitFor(() => expect(values("Wood")).toEqual(["Ash"]));
  await loom.client.database.addOption({
    databaseId: database.id,
    propertyId: property("Wood").id,
    name: "Oak",
  });
  await loom.client.database.addView({ databaseId: database.id, name: "All boats" });
  const [undone] = await undo(chat, turn);
  expect(undone!.left).toEqual([
    { what: "renamed", name: "Oak", now: "Oak 2", property: "Wood" },
    { what: "renamed", name: "All boats", now: "All boats 2" },
  ]);
  await vi.waitFor(() => expect(values("Wood")).toEqual(["Oak 2", "Ash", "Oak"]));
  expect(window.setup!.views.map(({ name }) => name)).toContain("All boats 2");
  expect(holds(rows[0]!)).toMatchObject({ Wood: "Oak 2" });
});

test("a value whose name the turn itself gave to another comes back by its own", async () => {
  const { chat, values, call } = await yard("Cleat");
  const { turn } = await turnOf(chat, [
    ...call({
      change: [
        {
          property: "Wood",
          choices: [
            { choice: "Oak", delete: true },
            { choice: "Ash", name: "Oak" },
          ],
        },
      ],
    }),
  ]);
  await vi.waitFor(() => expect(values("Wood")).toEqual(["Oak"]));
  const [undone] = await undo(chat, turn);
  expect(undone!.left).toEqual([]);
  await vi.waitFor(() => expect(values("Wood")).toEqual(["Oak", "Ash"]));
});

test("Undo puts names back that were handed on from one Property to another", async () => {
  const { chat, window, call } = await yard("Gaff");
  const before = window.names;
  const { turn } = await turnOf(chat, [
    ...call({
      change: [
        { property: "Shop", name: "Seller" },
        { property: "Plans", name: "Shop" },
      ],
    }),
  ]);
  await vi.waitFor(() => expect(window.names).toContain("Seller"));
  const [undone] = await undo(chat, turn);
  expect(undone!.left).toEqual([]);
  await vi.waitFor(() => expect(window.names).toEqual(before));
});

test("Claude marks the Date that says when Tasks are due, reads which it is, and Undo", async () => {
  const { chat, database, window, property, call } = await yard("Due");
  const dates = [
    { name: "Due", type: "date" as const },
    { name: "Bought", type: "date" as const },
  ];
  const { turn, made } = await turnOf(chat, [...call({ add: dates, dueDate: "due" })]);
  expect(made[0]!.change).toEqual({
    type: "setup",
    did: ["Added Due", "Added Bought", "Made Due the due date"],
  });
  await vi.waitFor(() => expect(window.setup!.dueDate).toBe(property("Due").id));
  expect((await did(chat, "read", { page: database.id })).text).toContain(
    "Due (Date; the due date), Bought (Date)",
  );

  const none = await did(chat, ...call({ dueDate: null }));
  expect(none.pages![0]!.change).toMatchObject({ did: ["Due is no longer the due date"] });
  expect((await did(chat, ...call({ dueDate: null }))).text).toContain("It was so already.");
  expect(await refused(chat, ...call({ dueDate: "Wood" }))).toContain(
    "Only a Date, or a Formula that gives one, can be the due date, and this Property is a Choice",
  );
  expect(await refused(chat, ...call({ dueDate: "Until" }))).toContain("no such Property");

  // The person marks one meanwhile, which Claude hasn't seen.
  await loom.client.database.setDueDate({
    databaseId: database.id,
    propertyId: property("Bought").id,
  });
  expect(await refused(chat, ...call({ dueDate: "Due" }))).toContain("Read the Database again");
  const [undone] = await undo(chat, turn);
  expect(undone!.left).toContainEqual({ what: "due-date" });
  await vi.waitFor(() => expect(window.names).not.toContain("Due"));
  // The one the person marked went with the turn that made it.
  expect(window.setup!.dueDate).toBeUndefined();
});

test("Claude gives the rows' titles another name, reads it, and Undo", async () => {
  const { chat, database, window, call } = await yard("Name", [{ title: "Raft" }]);
  const { turn, made } = await turnOf(chat, [
    ...call({
      change: [{ property: "Title", name: "Boat" }],
      views: [{ view: "Table", widths: { Boat: 300 } }],
    }),
  ]);
  expect(made[0]!.change).toMatchObject({
    did: ["Renamed Title to Boat", "Changed how wide the columns of “Table” are"],
  });
  await vi.waitFor(() => expect(window.setup!.titleName).toBe("Boat"));
  const { text } = await did(chat, "read", { page: database.id });
  for (const words of ["The rows' titles are called Boat", "widths Boat 300", "| Boat | Wood |"]) {
    expect(text).toContain(words);
  }

  expect(
    await refused(chat, ...call({ change: [{ property: "Boat", type: "number" }] })),
  ).toContain("can get another `name`, and nothing else");
  expect(await refused(chat, ...call({ change: [{ property: "Boat", name: "wood" }] }))).toContain(
    "There is already a Property called “Wood”.",
  );
  // The person renames it meanwhile, which Claude hasn't seen.
  const rename = (name: string) =>
    loom.client.database.renameTitle({ databaseId: database.id, name });
  await rename("Vessel");
  expect(
    await refused(chat, ...call({ change: [{ property: "Vessel", name: "Ship" }] })),
  ).toContain("Read the Database again");
  await rename("Boat");
  const [undone] = await undo(chat, turn);
  expect(undone!.left).toEqual([]);
  await vi.waitFor(() => expect(window.setup!.titleName).toBeUndefined());
});

test("Claude says what Quick note asks for, reads it, and Undo", async () => {
  const { chat, database, window, call, property } = await yard("Quick");
  const ids = (...names: string[]) => names.map((name) => property(name).id);
  const day = { name: "Seen", type: "date" as const };
  const { turn, made } = await turnOf(chat, [
    ...call({ add: [day], quickNote: ["Seen", "wood", "Seen"] }),
  ]);
  expect(made[0]!.change).toMatchObject({
    did: ["Added Seen", "Changed what Quick note asks for"],
  });
  await vi.waitFor(() => expect(window.setup!.quickEntry).toEqual(ids("Seen", "Wood")));
  const { text } = await did(chat, "read", { page: database.id });
  expect(text).toContain("Quick note asks for the title, Seen, Wood\n");
  expect((await did(chat, ...call({ quickNote: ["Seen", "Wood"] }))).text).toContain("so already");

  const site = { name: "Site", type: "web" as const };
  const asksForSite = await refused(chat, ...call({ add: [site], quickNote: ["Site"] }));
  expect(asksForSite).toContain("Quick note can't ask for a Web address");
  expect(await refused(chat, ...call({ quickNote: ["Sail"] }))).toContain("no such Property");
  // The person picks others meanwhile, which Claude hasn't seen.
  const pick = (properties: string[]) =>
    loom.client.database.setQuickEntry({ databaseId: database.id, properties });
  await pick([]);
  expect(await refused(chat, ...call({ quickNote: null }))).toContain("Read the Database again");
  await pick(ids("Seen", "Wood"));
  const [undone] = await undo(chat, turn);
  expect(undone!.left).toEqual([]);
  await vi.waitFor(() => expect(window.setup!.quickEntry).toBeUndefined());
});

test("Claude makes a Database that has a due date", async () => {
  const { chat } = await yard("Yard");
  const properties = [
    { name: "State", type: "status" as const },
    { name: "Until", type: "date" as const },
    { name: "Start", type: "formula" as const, formula: "[Until]-3" },
  ];
  const { pages: made } = await did(chat, "create", {
    pages: [{ title: "Jobs", database: { properties, dueDate: "Until" } }],
  });
  const window = await DatabaseWindow.open(loom, made![0]!.id);
  expect(window.setup!.dueDate).toBe(window.setup!.properties[1]!.id);
  const { pages: other } = await did(chat, "create", {
    pages: [{ title: "Jobs", database: { properties, dueDate: "Start" } }],
  });
  const second = await DatabaseWindow.open(loom, other![0]!.id);
  expect(second.setup!.dueDate).toBe(second.setup!.properties[2]!.id);
  expect(
    await refused(chat, "create", {
      pages: [{ title: "Jobs", database: { properties, dueDate: "State" } }],
    }),
  ).toContain("Only a Date, or a Formula that gives one, can be the due date");
});

/** What is in the Trash of these, by the names it is under. */
async function trashedOf({ id }: { id: string }) {
  for await (const { type, data } of await loom.client.trash.list()) {
    if (type !== "snapshot") continue;
    return data.flatMap((entry) =>
      entry.kind === "property" && entry.databaseId === id
        ? [`${entry.property.name}: ${entry.values}`]
        : [],
    );
  }
  throw new Error("The stream ended");
}

test("another type is told what it would empty first, and all of it is undone with the turn", async () => {
  const { chat, database, rows, window, property, call } = await yard("Keel", [
    { title: "Skiff" },
    { title: "Punt" },
    { title: "Raft" },
  ]);
  const [skiff, punt, raft] = rows as [Page, Page, Page];
  await did(chat, ...call({ add: [{ name: "Length", type: "text" }] }));
  const lengths = [
    [skiff, "12"],
    [punt, "about 300"],
    [raft, "4.5"],
  ] as const;
  await did(chat, "edit", {
    edits: lengths.map(([{ id: page }, Length]) => ({ page, values: { Length } })),
  });

  const asked = await refused(
    chat,
    ...call({ change: [{ property: "Length", type: "number", name: "Metres" }] }),
  );
  expect(asked).toContain("1 of 3 values doesn't fit Number");
  expect(asked).toContain("`emptying`: 1");
  expect(asked).toContain("“about 300”");
  expect(property("Length").type).toBe("text");

  const { turn, made } = await turnOf(
    chat,
    call({ change: [{ property: "Length", type: "number", emptying: 1, decimals: 1 }] }),
    // It knows what became of the rows.
    ["edit", { edits: [{ page: skiff.id, values: { Length: 13 } }] }],
  );
  expect(made[0]!.change).toEqual({
    type: "setup",
    did: [
      "Changed Length to Number",
      "Kept the old values in the Trash, as Length (Text)",
      "Changed how Length looks",
    ],
  });
  await vi.waitFor(() => expect(window.holds(skiff)).toMatchObject({ Length: 13 }));
  expect(window.holds(raft)).toMatchObject({ Length: 4.5 });
  expect(window.holds(punt)).not.toHaveProperty("Length");
  expect(await trashedOf(database)).toEqual(["Length (Text): 3"]);

  const [undone] = await undo(chat, turn);
  expect(undone).toMatchObject({ left: [] });
  await vi.waitFor(() => expect(property("Length").type).toBe("text"));
  expect(property("Length")).not.toHaveProperty("decimals");
  expect(lengths.map(([row]) => window.holds(row).Length)).toEqual(["12", "about 300", "4.5"]);
  expect(await trashedOf(database)).toEqual([]);
  await undo(chat, turn, true);
  await vi.waitFor(() => expect(window.holds(skiff)).toMatchObject({ Length: 13 }));
  expect(property("Length")).toMatchObject({ type: "number", decimals: 1 });
  expect(await trashedOf(database)).toEqual(["Length (Text): 3"]);
});

test("Undo of the Database alone gives rows back what another type took, also where Claude wrote or that were away", async () => {
  const { projectId, chat, database, rows, holds, person, property, call } = await yard(
    "Sheer",
    ["Skiff", "Punt", "Raft", "Dory"].map((title) => ({ title })),
  );
  const [skiff, punt, raft, dory] = rows as [Page, Page, Page, Page];
  await did(chat, ...call({ add: [{ name: "Length", type: "text" }] }));
  await did(chat, "edit", {
    edits: rows.map(({ id: page }) => ({ page, values: { Length: "about 300" } })),
  });
  const { page } = loom.client;
  await page.remove({ pageId: raft.id });
  const { turn } = await turnOf(
    chat,
    ["read", { page: skiff.id }],
    [...call({ change: [{ property: "Length", type: "number", emptying: 3 }] })],
    ["edit", { edits: [{ page: skiff.id, title: "Long skiff" }] }],
  );
  await loom.client.trash.restore({ id: raft.id });
  await vi.waitFor(() => {
    for (const row of rows) expect(holds(row)).not.toHaveProperty("Length");
  });
  await person(dory, "Length", 4);
  // One that is away again when it is undone gets it as it comes back.
  await page.move({
    pageId: punt.id,
    to: { in: { projectId, workspaceId: null, parentId: null } },
  });

  const undone = await undo(chat, turn, false, [database.id]);
  expect(undone.map(({ title, left }) => [title, left])).toEqual([
    ["Boats", []],
    ["Dory", [{ what: "value", property: "Length" }]],
  ]);
  await vi.waitFor(() => expect(property("Length").type).toBe("text"));
  expect(holds(skiff)).toMatchObject({ Length: "about 300" });
  expect(holds(raft)).toMatchObject({ Length: "about 300" });
  expect(holds(dory)).toMatchObject({ Length: "4" });
  await page.move({
    pageId: punt.id,
    to: { in: { projectId, workspaceId: null, parentId: database.id } },
  });
  await vi.waitFor(() => expect(holds(punt)).toMatchObject({ Length: "about 300" }));

  await undo(chat, turn, true, [database.id]);
  await vi.waitFor(() => expect(holds(skiff)).not.toHaveProperty("Length"));
  expect(holds(dory)).toMatchObject({ Length: 4 });
  await undo(chat, turn, false, [database.id]);
  await vi.waitFor(() => expect(holds(skiff)).toMatchObject({ Length: "about 300" }));
  expect(holds(raft)).toMatchObject({ Length: "about 300" });
});

test("Claude deletes a Property into the Trash, and Undo of the turn brings it back", async () => {
  const { chat, database, rows, property, holds, call } = await yard("Oar", [
    { title: "Skiff", values: { Wood: "Oak", State: "Drying" } },
  ]);
  const [skiff] = rows as [Page];
  const both = [
    { property: "Wood", delete: true },
    { property: "State", delete: true },
  ] as const;
  const { turn, made } = await turnOf(chat, call({ change: [...both] }));
  expect(made[0]!.change).toEqual({ type: "setup", did: ["Deleted Wood", "Deleted State"] });
  await vi.waitFor(() => expect(property("State").deleted).toBe(true));
  expect((await trashedOf(database)).toSorted()).toEqual(["State: 1", "Wood: 1"]);
  // It isn't one of the Properties any more, wherever Claude looks.
  for (const page of [database.id, skiff.id]) {
    expect((await did(chat, "read", { page })).text).not.toMatch(/Wood|Oak|State/);
  }
  const oak = { page: skiff.id, values: { Wood: "Oak" } };
  expect(await refused(chat, "edit", { edits: [oak] })).toContain("no such Property");

  const [undone] = await undo(chat, turn);
  expect(undone).toMatchObject({ left: [] });
  await vi.waitFor(() => expect(holds(skiff)).toEqual({ Wood: "Oak", State: "Drying" }));
  expect(await trashedOf(database)).toEqual([]);
});

test("Undo names a type and a deleted Property that it can't bring back", async () => {
  const { chat, database, property, window, call } = await yard("Sail");
  const { turn } = await turnOf(
    chat,
    call({
      change: [
        { property: "Shop", type: "text" },
        { property: "Wood", delete: true },
      ],
    }),
  );
  await vi.waitFor(() => expect(property("Shop").type).toBe("text"));
  const of = { databaseId: database.id, propertyId: property("Shop").id };
  await loom.client.database.changeType({ ...of, type: "choice" });
  await loom.client.trash.deleteForGood({ ids: [property("Wood").id] });
  const [undone] = await undo(chat, turn);
  expect(undone!.left).toEqual([
    { what: "type", property: "Shop" },
    { what: "property", property: "Wood" },
  ]);
  await vi.waitFor(() => expect(window.names).not.toContain("Wood"));
});

test("a number has a look, which Claude is told, and the chat reads all its decimals", async () => {
  const { chat, database, rows, property, call } = await yard("Net", [{ title: "Skiff" }]);
  const added = await did(
    chat,
    ...call({
      add: [
        { name: "Paid", type: "number", look: "euro", decimals: 0 },
        { name: "Done", type: "number", look: "percent" },
      ],
    }),
  );
  expect(added.text).toContain("Paid (Number; in euros; shown with 0 decimals)");
  expect(added.text).toContain("Done (Number; in percent, so 0.15 is 15%)");
  const filled = await did(chat, "edit", {
    edits: [{ page: rows[0]!.id, values: { Paid: 12.5, Done: "15%" } }],
  });
  expect(filled.pages![0]!.change).toMatchObject({
    values: [
      { property: "Paid", to: "12,50\u00a0€" },
      { property: "Done", to: "15\u00a0%" },
    ],
  });
  expect((await did(chat, "read", { page: database.id })).text).toContain("| 12.5 | 0.15 |");
  await did(chat, ...call({ change: [{ property: "Paid", look: null, decimals: null }] }));
  await vi.waitFor(() => expect(property("Paid")).not.toHaveProperty("look"));
  expect(await refused(chat, ...call({ change: [{ property: "Wood", look: "euro" }] }))).toContain(
    "Only a Number has a look",
  );
  expect(
    await refused(chat, ...call({ add: [{ name: "A", type: "text", decimals: 1 }] })),
  ).toContain("`look`, `decimals` and `bar` are for a Number");
});

test("a number has a bar beside it, and Undo takes that away again", async () => {
  const { chat, database, property, call } = await yard("Keel", [{ title: "Skiff" }]);
  const added = await did(
    chat,
    ...call({ add: [{ name: "Ready", type: "number", look: "percent", bar: 1 }] }),
  );
  expect(added.text).toContain(
    "Ready (Number; in percent, so 0.15 is 15%; with a bar that is full at 1)",
  );
  await vi.waitFor(() => expect(property("Ready")).toMatchObject({ bar: 1 }));
  const { turn, made } = await turnOf(chat, [
    ...call({ change: [{ property: "Ready", bar: 1.5 }] }),
  ]);
  expect(made[0]!.change).toEqual({ type: "setup", did: ["Changed how Ready looks"] });
  await vi.waitFor(() => expect(property("Ready")).toMatchObject({ bar: 1.5 }));
  await undo(chat, turn);
  await vi.waitFor(() => expect(property("Ready")).toMatchObject({ bar: 1 }));
  await did(chat, "read", { page: database.id });
  await did(chat, ...call({ change: [{ property: "Ready", bar: null }] }));
  await vi.waitFor(() => expect(property("Ready")).not.toHaveProperty("bar"));
  expect(await refused(chat, ...call({ change: [{ property: "Wood", bar: 5 }] }))).toContain(
    "Only a Number has a look",
  );
});

test("a hidden Property is in no new View, stays hidden as another type, and Undo shows it again", async () => {
  const { chat, database, property, window, call } = await yard("Bilge");
  const added = await did(
    chat,
    ...call({
      add: [
        { name: "Each", type: "number" },
        { name: "Rate", type: "number", hidden: true },
      ],
    }),
  );
  expect(added.text).toContain("Rate (Number; hidden on a row's page)");
  const { turn, made } = await turnOf(chat, [
    ...call({
      change: [{ property: "Each", hidden: true, type: "text" }],
      views: [{ name: "New" }],
    }),
  ]);
  expect(made[0]!.change).toMatchObject({
    did: expect.arrayContaining(["Hid Each on the pages of rows", "Changed Each to Text"]),
  });
  await vi.waitFor(() => expect(property("Each")).toMatchObject({ type: "text", hidden: true }));
  const { shown } = window.setup!.views.find(({ name }) => name === "New")!;
  expect(shown).toContain(property("Wood").id);
  expect(shown).not.toContain(property("Each").id);
  expect(shown).not.toContain(property("Rate").id);
  await undo(chat, turn);
  await vi.waitFor(() => expect(property("Each")).toMatchObject({ type: "number" }));
  expect(property("Each").hidden ?? false).toBe(false);
  await loom.client.database.changeProperty({
    databaseId: database.id,
    propertyId: property("Rate").id,
    hidden: false,
  });
  await vi.waitFor(() => expect(property("Rate").hidden ?? false).toBe(false));
});

test("Claude is told which values a row leaves behind where it moves", async () => {
  const { chat, rows, holds, plan, call } = await yard("Anchor", [
    { title: "Skiff", values: { Wood: "Oak", State: "Drying" } },
    { title: "Punt" },
  ]);
  await did(chat, ...call({ change: [{ property: "Plans", delete: true }] }));
  const [skiff, punt] = rows as [Page, Page];
  const { made: moved, turn } = await turnOf(chat, [
    "move",
    { moves: [{ page: skiff.id, in: plan.id }] },
  ]);
  expect(moved[0]!.change).toMatchObject({ type: "moved", left: ["Wood", "State"] });
  await undo(chat, turn);
  await vi.waitFor(() => expect(holds(skiff)).toEqual({ Wood: "Oak", State: "Drying" }));
  const said = await did(chat, "move", { moves: [{ page: skiff.id, in: plan.id }] });
  expect(said.text).toMatch(/there is no place for these values.*Skiff\S*: Wood, State/s);
  const beside = await did(chat, "move", { moves: [{ page: punt.id, in: skiff.id }] });
  expect(beside.pages![0]!.change).toMatchObject({ left: ["State"] });
});

test("names a Database had before they counted as the same go on working, each by its own", async () => {
  const { chat, database, person, call } = await yard("Strand", [{ title: "Skiff" }]);
  await did(
    chat,
    ...call({
      add: [
        { name: "Straße", type: "text" },
        { name: "Road", type: "text" },
        { name: "Day", type: "text" },
        { name: "Due date", type: "text" },
        { name: "Maß", type: "text" },
        { name: "Both", type: "formula", formula: '[Straße]&"/"&[Road]&"/"&[Due date]' },
      ],
      change: [
        { property: "Wood", choices: [{ name: "Groß" }, { name: "Large" }, { name: "Weiß" }] },
      ],
      views: [{ name: "Süß" }, { name: "Sweet" }, { name: "Naß" }],
    }),
  );
  // An older Loom took both.
  const db = new DatabaseSync(join(server.dataDir, "loom.db"));
  for (const change of [
    "properties SET name = 'STRASSE' WHERE name = 'Road'",
    "properties SET name = 'Due  date' WHERE name = 'Day'",
    `properties SET setup = replace(setup, '"Large"', '"GROSS"') WHERE name = 'Wood'`,
    "views SET name = 'SÜSS' WHERE name = 'Sweet'",
  ]) {
    db.prepare(`UPDATE ${change} AND database_id = ?`).run(database.id);
  }
  db.close();

  const window = await DatabaseWindow.open(loom, database.id);
  expect(window.names.slice(5)).toEqual([
    "Straße",
    "STRASSE",
    "Due  date",
    "Due date",
    "Maß",
    "Both",
  ]);
  const { text } = await did(chat, "read", { page: database.id });
  expect(text).toContain('Both (Formula: [Straße]&"/"&[STRASSE]&"/"&[Due date]; gives a Text)');
  const [row] = rowsIn(await pages(), database);
  await did(chat, "read", { page: row!.id });
  await did(chat, "edit", {
    edits: [
      {
        page: row!.id,
        values: { STRASSE: "two", Straße: "one", "Due date": "three", Wood: "GROSS" },
      },
    ],
  });
  const read = await did(chat, "read", { page: row!.id });
  expect(read.text).toContain("- Straße (Text): one\n- STRASSE (Text): two\n");
  expect(read.text).toContain("- Due  date (Text): (empty)\n- Due date (Text): three\n");
  expect(read.text).toContain("- Both (Formula): one/two/three");
  expect(read.text).toContain("- Wood (Choice): GROSS");
  const wood = window.setup!.properties.find(({ name }) => name === "Wood")!;
  const gross = optionsOf(wood).find(({ name }) => name === "GROSS")!;
  await vi.waitFor(() => expect(window.holds(row!)["Wood"]).toBe(gross.id));

  // What is set up otherwise with its own name is no new name.
  await did(
    chat,
    ...call({
      change: [
        {
          property: "STRASSE",
          name: "STRASSE",
          type: "choice",
        },
        { property: "Wood", choices: [{ choice: "GROSS", name: "GROSS", before: "Groß" }] },
      ],
      views: [{ view: "SÜSS", name: "SÜSS", filters: [{ property: "STRASSE", test: "filled" }] }],
    }),
  );
  const street = window.setup!.properties.find(({ name }) => name === "Straße")!;
  await person(row!, "Wood", null);
  const rename = (name: string) =>
    loom.client.database.changeProperty({ databaseId: database.id, propertyId: street.id, name });
  await expect(rename("strasse")).rejects.toThrow("already a Property called “STRASSE”");
  await rename("Straße");

  // Nor does a new one come beside them, whoever asks.
  const no = async (changes: Changes) => refused(chat, ...call(changes));
  await did(chat, "read", { page: database.id });
  expect(await no({ add: [{ name: "MASS", type: "text" }] })).toContain("No two share a name");
  expect(await no({ change: [{ property: "Shop", name: "mass" }] })).toContain("already");
  expect(await no({ change: [{ property: "Wood", choices: [{ name: "WEISS" }] }] })).toContain(
    "a value of that name already",
  );
  expect(await no({ views: [{ name: "NASS" }] })).toContain("a View of that name already");
});

test("the answer and the chat name the Property that rows wait by", async () => {
  const { chat, database, call } = await yard("Waiting yard");
  const changed = async (changes: Changes) => {
    const { pages: about } = await did(chat, ...call(changes));
    return about![0]!.change;
  };
  await changed({
    add: [
      { name: "Waits for", type: "pages", linksTo: database.id },
      { name: "Starts", type: "date" },
    ],
  });
  expect(await changed({ waits: { by: "Waits for" } })).toMatchObject({
    did: ["Had rows wait for others by Waits for"],
  });
  expect(await changed({ waits: null })).toMatchObject({
    did: [expect.stringContaining("Waits for")],
  });
});
