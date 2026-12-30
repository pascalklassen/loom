// A button for new rows in a Page's text, and Claude, over the wire: it puts one in and
// changes it, by the names of the Properties. One of a Database that the Session doesn't
// see tells nothing of it, and can't be pointed there (docs/adr/0007-agents-see-one-project.md).

import { titleColumn, type NewRowSettings, type Page } from "@loom/contract";
import { newRowsIn, type NewRowAttrs } from "@loom/pages";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { did, refused, turnOf } from "../testing/claude-calls.ts";
import { DatabaseWindow } from "../testing/database-window.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { PageWindow } from "../testing/page-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { writtenPage, type Block } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000 });

let server: SpawnedServer;
let loom: WsClient;
const windows: PageWindow[] = [];
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"]);
  loom = await connectClient(server);
});
afterAll(async () => {
  for (const window of windows) window.sync.close();
  loom?.close();
  await server?.stop();
});

const buttonsOn = async ({ id }: Pick<Page, "id">): Promise<NewRowAttrs[]> => {
  const window = new PageWindow(loom, id);
  windows.push(window);
  await vi.waitFor(() => expect(window.isOpen).toBe(true));
  return newRowsIn(window.state.doc);
};
const written = (...lines: string[]) => ["```new-row", ...lines, "```"].join("\n");
const buttonFor = (database: string, settings: Partial<NewRowSettings> = {}): Block => ({
  type: "newRow",
  attrs: { database, label: "", asks: null, template: null, ...settings },
});

interface Book {
  id: string;
  template: string;
  idOf: (name: string) => string;
}
/** A Database of what was spent, with a Template. */
async function book(projectId: string, title: string): Promise<Book> {
  const maker = await AgentChat.start(loom, projectId, "full-access");
  const { pages: made } = await did(maker, "create", {
    pages: [
      {
        title,
        database: {
          properties: [
            { name: "Amount", type: "number" },
            { name: "Kind", type: "choice", choices: ["Food", "Fuel"] },
            { name: "Receipt", type: "web" },
          ],
        },
      },
    ],
  });
  const { id } = made![0]!;
  const { id: template } = await loom.client.page.create({
    projectId,
    workspaceId: null,
    parentId: id,
    title: "Filling station",
    template: true,
  });
  const { setup } = await DatabaseWindow.open(loom, id);
  return { id, template, idOf: (name) => setup!.properties.find((each) => each.name === name)!.id };
}

let projectId: string;
let plan: Page;
let own: Book;
let chat: AgentChat;
let count = 0;
beforeEach(async () => {
  count += 1;
  ({ id: projectId } = await loom.client.project.add({ name: `House ${count}` }));
  plan = await writtenPage(loom, { projectId }, "Plan", ["What we spend"]);
  own = await book(projectId, "Expenses");
  chat = await AgentChat.start(loom, projectId, "full-access");
}, 30_000);

test("is put in and changed with Edit, by names, and undone with its turn", async () => {
  await did(chat, "read", { page: plan.id });
  const placed = written(
    `database: /pages/${own.id}`,
    'label: "Add an expense"',
    'asks: ["Amount","Title"]',
    `template: "/pages/${own.template}"`,
  );
  await did(chat, "edit", { edits: [{ page: plan.id, passages: [{ new: placed }] }] });
  const button = {
    database: own.id,
    label: "Add an expense",
    asks: [own.idOf("Amount"), titleColumn],
    template: own.template,
  };
  expect(await buttonsOn(plan)).toEqual([button]);
  expect((await did(chat, "read", { page: plan.id })).text).toContain(placed);

  // One line of it changes one setting, and one that is left out is as in a new button.
  const { turn } = await turnOf(chat, [
    "edit",
    {
      edits: [
        {
          page: plan.id,
          passages: [
            { old: 'asks: ["Amount","Title"]', new: 'asks: ["amount", "Kind"]' },
            { old: 'label: "Add an expense"', new: "" },
          ],
        },
      ],
    },
  ]);
  const changed = { ...button, label: "", asks: [own.idOf("Amount"), own.idOf("Kind")] };
  expect(await buttonsOn(plan)).toEqual([changed]);
  await loom.client.session.undoTurn({ sessionId: chat.id, turn, again: false });
  expect(await buttonsOn(plan)).toEqual([button]);
});

test("goes on asking for a Property by its new name", async () => {
  const page = await writtenPage(loom, { projectId }, "Household", [
    buttonFor(own.id, { asks: [own.idOf("Amount")] }),
  ]);
  await did(chat, "read", { page: own.id });
  await did(chat, "change_database", {
    database: own.id,
    change: [{ property: "Amount", name: "Euros" }],
  });
  expect((await did(chat, "read", { page: page.id })).text).toContain('asks: ["Euros"]');
});

/** What Claude is told when it can't have such a button in a new Page. */
const make = (...lines: string[]) =>
  refused(chat, "create", { pages: [{ title: "New", text: written(...lines) }] });

test("is refused when it asks for what it can't, and says what it can", async () => {
  const database = `database: /pages/${own.id}`;
  for (const name of ["Color", "Receipt"]) {
    expect(await make(database, `asks: ["${name}"]`)).toContain(
      `A button can't ask for “${name}”. In this Database it can ask for “Title”, “Amount”, “Kind”.`,
    );
  }
  expect(await make(database, "asks: Amount")).toContain("`asks` needs a value as JSON");
  expect(await make(database, 'color: "red"')).toContain("Each further line is one of these");
  expect(await make('label: "Add"')).toContain("starts with “database: /pages/<id>”");
  expect(await make(`database: /pages/${plan.id}`)).toContain("no Database");
  const other = await book(projectId, "Trips");
  expect(await make(database, `template: "/pages/${other.template}"`)).toContain(
    "one of its own Database's Templates",
  );
});

test("tells nothing of a Database the Session doesn't see, stays as it is, and can't be made for it", async () => {
  const { id: elsewhere } = await loom.client.project.add({ name: `Harbor ${count}` });
  const hidden = await book(elsewhere, "Ledger");
  const settings = { asks: [hidden.idOf("Amount")], template: hidden.template };
  const page = await writtenPage(loom, { projectId }, "Notes", [
    "Before",
    buttonFor(hidden.id, settings),
  ]);
  const [kept] = await buttonsOn(page);
  const { text } = await did(chat, "read", { page: page.id });
  expect(text).toContain("kept: ");
  expect(text).not.toMatch(/ledger|amount|filling/i);

  await did(chat, "edit", {
    edits: [{ page: page.id, passages: [{ old: "Before", new: "In front" }] }],
  });
  expect(await buttonsOn(page)).toEqual([kept]);
  const line = /kept: .*/.exec(text)![0];
  for (const refusal of [
    await refused(chat, "edit", {
      edits: [{ page: page.id, passages: [{ old: line, new: 'label: "Mine"' }] }],
    }),
    await refused(chat, "create", {
      pages: [{ title: "Copy", text: written(`database: /pages/${hidden.id}`) }],
    }),
  ]) {
    expect(refusal).toContain("This chat sees no Page at");
    expect(refusal).not.toMatch(/ledger|amount|filling/i);
  }
  expect(await buttonsOn(page)).toEqual([kept]);
});
