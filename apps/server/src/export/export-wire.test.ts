// Exports over the wire: a window asks for one, and what lies in the folder, or came as
// a zip file, is looked at as the person would find it.

import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  exportFileUrl,
  type ExportOf,
  type ExportStatus,
  type Page,
  type PropertyType,
  type StoredValue,
  viewSettings,
  type ViewBlockSettings,
  type ViewSettings,
} from "@loom/contract";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { runGit } from "../git/git-runner.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { file, idOf, picture, send } from "../testing/send-attachment.ts";
import { rawRequest, spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { standInGit } from "../testing/stand-in-git.ts";
import { readZip } from "../testing/read-zip.ts";
import {
  lineOf,
  linkOf,
  linkTo,
  styled,
  writtenPage,
  type Block,
} from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let server: SpawnedServer;
let loom: WsClient;
let outside: string;
beforeAll(async () => {
  outside = mkdtempSync(join(tmpdir(), "loom-export-"));
  server = await spawnServer(["--agent", "fake"]);
  loom = await connectClient(server);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  rmSync(outside, { recursive: true, force: true });
});

const newProject = async (name: string): Promise<string> =>
  (await loom.client.project.add({ name })).id;
/** The id of a Page or chat that never was. */
const nobody = "00000000-0000-4000-8000-000000000000";
const inside = ({ id, projectId }: Page) => ({ projectId, parentId: id });

/** What the last one is doing right now. */
async function statusNow(): Promise<ExportStatus | null> {
  for await (const { data } of await loom.client.export.status()) return data;
  throw new Error("The stream ended");
}

/** A new empty folder for a test's exports. */
let count = 0;
const newFolder = (): string => {
  count += 1;
  const folder = join(outside, String(count));
  mkdirSync(folder);
  return folder;
};

/** Follows the export until it is over. */
async function over(id: string): Promise<ExportStatus> {
  for await (const { data } of await loom.client.export.status()) {
    if (data?.id === id && data.state !== "running") return data;
  }
  throw new Error("The stream ended");
}

/** Writes it into a folder, and answers with what became of it. */
async function exported(of: ExportOf, folder = newFolder()): Promise<ExportStatus> {
  const started = await loom.client.export.start({ as: "markdown", of, folder });
  if (!started.began) throw new Error(`${started.folder} is there already`);
  return over(started.status.id);
}

/** All files below a folder, their paths with `/`. */
const filesIn = (folder: string): string[] =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1))
    .map((path) => path.replaceAll("\\", "/"))
    .toSorted();

async function read(of: ExportOf): Promise<{ files: string[]; text: (path: string) => string }> {
  const { state, folder, why } = await exported(of);
  expect({ state, why }).toEqual({ state: "done", why: null });
  return {
    files: filesIn(folder!),
    text: (path) => readFileSync(join(folder!, path), "utf8"),
  };
}

test("a Page goes out with everything in it, laid out like the tree, and its links lead to the files", async () => {
  const projectId = await newProject("Garden");
  const beside = await writtenPage(loom, { projectId }, "Shed");
  const garden = await writtenPage(loom, { projectId }, "Garden");
  const beds = await writtenPage(loom, inside(garden), "Beds & paths");
  const north = await writtenPage(loom, inside(beds), "North bed (shade)", [
    lineOf(styled("Up: "), linkTo(garden.id, "bold"), styled(", and "), linkTo(beside.id)),
  ]);
  const plan = await writtenPage(loom, inside(garden), "Plan", [
    { type: "heading", attrs: { level: 1 }, content: [styled("This *year*")] },
    lineOf(styled("First "), linkTo(north.id), linkTo(nobody)),
    { type: "callout", attrs: { icon: "🌱" }, content: [lineOf(styled("Slowly"))] },
    { type: "callout", attrs: { icon: ":info/blue:" }, content: [lineOf(styled("By hand"))] },
  ]);
  await loom.client.page.setIcon({ pageId: garden.id, icon: ":trees/green:" });
  await loom.client.page.setIcon({ pageId: plan.id, icon: "🌻" });

  const { files, text } = await read({ kind: "page", id: garden.id });
  expect(files).toEqual([
    "Beds & paths.md",
    "Beds & paths/North bed (shade).md",
    "Garden.md",
    "Plan.md",
  ]);
  expect(text("Garden.md")).toBe("# Garden\n");
  // The title is the one heading of the first level.
  expect(text("Plan.md")).toBe(
    [
      "# 🌻 Plan",
      "## This \\*year\\*",
      "First [North bed (shade)](Beds%20%26%20paths/North%20bed%20%28shade%29.md)Deleted Page",
      "> 🌱 Slowly",
      // Only Loom can draw its own icons.
      "> By hand\n",
    ].join("\n\n"),
  );
  // A Page that isn't in the export stays readable words.
  expect(text("Beds & paths/North bed (shade).md")).toBe(
    "# North bed (shade)\n\nUp: [**Garden**](../Garden.md), and Shed\n",
  );
});

const origin = "https://loom.example:4780";
const copied = async ({ id }: Page): Promise<string> =>
  (await loom.client.page.markdown({ pageId: id, origin })).markdown;
const leadingTo = (path: string) => `${origin}${path}`;

test("a Page copied as Markdown reads as its file does, with its links and pictures leading into Loom", async () => {
  const projectId = await newProject("Orchard");
  const photo = await send(server, loom, "a photo");
  const trees = await writtenPage(loom, { projectId }, "Trees (old)");
  const gone = await writtenPage(loom, { projectId }, "Hedge");
  const books = await newDatabase(projectId, "Books");
  const ids = await withProperties(books, { Pages: "number" });
  const one = await newRow(books, "One", { [ids["Pages"]!]: 7 });
  const plan = await writtenPage(loom, { projectId }, "Plan", [
    { type: "heading", attrs: { level: 1 }, content: [styled("Now")] },
    lineOf(styled("Dig", "bold"), styled(" by "), linkTo(trees.id), linkTo(gone.id)),
    lineOf(linkOf({ kind: "file", projectId, path: "src/a b.ts", lines: { from: 2, to: 3 } })),
    picture(photo, "a gate.jpg", "The gate") as Block,
    view(books.id),
  ]);
  await loom.client.page.remove({ pageId: gone.id });
  await loom.client.page.setIcon({ pageId: plan.id, icon: "🌻" });

  const text = await copied(plan);
  expect(text.split("\n\n")).toEqual([
    "# 🌻 Plan",
    "## Now",
    `**Dig** by [Trees (old)](${leadingTo(`/pages/${trees.id}`)})Hedge`,
    "src/a b.ts:2–3",
    `![The gate](${leadingTo(`/attachments/${photo}/a%20gate.jpg`)})`,
    "*The gate*",
    `[Books](${leadingTo(`/pages/${books.id}`)})`,
    expect.stringContaining(`[One](${leadingTo(`/pages/${one.id}`)})`),
  ]);
  // A row has its Properties, a Database its rows.
  expect(await copied(one)).toBe("# One\n\n- **Pages:** 7\n");
  expect(await copied(books)).toMatch(/^# Books\n\n\| Title +\| Pages +\|/);
  await expect(copied(gone)).rejects.toThrow(gone.id);
});

const column = (words: string) => ({ type: "column", content: [lineOf(styled(words))] });

test("a section goes out as one that folds, and columns one under the other", async () => {
  const projectId = await newProject("Stove");
  await writtenPage(loom, { projectId }, "Stove", [
    {
      type: "fold",
      content: [
        // Readers of Markdown take the title as HTML.
        { type: "foldTitle", content: [styled("Oven", "bold"), styled(" & a <hob> *")] },
        lineOf(styled("Two *rings*")),
        { type: "columns", content: [column("Left"), column("Right")] },
        // How it looks stays in Loom.
        { type: "styled", attrs: { look: "Warning" }, content: [lineOf(styled("Hot"))] },
      ],
    },
  ]);
  const { text } = await read({ kind: "project", id: projectId });
  expect(text("Stove.md")).toBe(
    [
      "# Stove",
      "<details>\n<summary>Oven &amp; a &lt;hob> *</summary>",
      "Two \\*rings\\*",
      "Left",
      "Right",
      "Hot",
      "</details>\n",
    ].join("\n\n"),
  );
});

test("what is in the Trash stays there, and a link to it is its name", async () => {
  const projectId = await newProject("Cellar");
  const gone = await writtenPage(loom, { projectId }, "Old shelves");
  await writtenPage(loom, inside(gone), "Screws");
  await writtenPage(loom, { projectId }, "Cellar", [lineOf(styled("Was: "), linkTo(gone.id))]);
  await loom.client.page.remove({ pageId: gone.id });
  const { files, text } = await read({ kind: "project", id: projectId });
  expect(files).toEqual(["Cellar.md"]);
  expect(text("Cellar.md")).toBe("# Cellar\n\nWas: Old shelves\n");
});

test("a web address in plain words leads where it says, and words in code stay as they are", async () => {
  const projectId = await newProject("Sailing");
  const address = "https://example.com/Mast_(sailing)?a_b=1";
  const lines = await writtenPage(loom, { projectId }, "Lines", [
    lineOf(styled(`See ${address}, or (http://example.org/a_b). Not http:// alone`)),
    lineOf(styled("Both "), styled(`${address}!`, "bold")),
    lineOf(styled(address, "code"), styled(" "), {
      ...styled(address),
      marks: [{ type: "link", attrs: { href: "https://example.com/" } }],
    }),
    { type: "codeBlock", attrs: { language: null }, content: [styled(address)] },
  ]);
  const books = await newDatabase(projectId, "Books");
  const ids = await withProperties(books, { Where: "text" });
  await newRow(books, "One", { [ids["Where"]!]: address });
  const { text } = await read({ kind: "project", id: projectId });
  const led = String.raw`[https://example.com/Mast\_(sailing)?a\_b=1](https://example.com/Mast_\(sailing\)?a_b=1)`;
  expect(text(`${lines.title}.md`).split("\n\n")).toEqual([
    "# Lines",
    String.raw`See ${led}, or ([http://example.org/a\_b](http://example.org/a_b)). Not http:// alone`,
    `Both **${led}!**`,
    `\`${address}\` ${led.replace(/\(https.*\)$/, "(https://example.com/)")}`,
    `\`\`\`\n${address}\n\`\`\`\n`,
  ]);
  expect(text("Books/One.md")).toContain(`- **Where:** ${led}\n`);
  expect(text("Books.md")).toContain(`| ${led} |`);
});

const listOf = (type: "bulletList" | "orderedList", start: number, ...items: Block[][]): Block => ({
  type,
  ...(type === "orderedList" ? { attrs: { start } } : {}),
  content: items.map((content) => ({ type: "listItem", content })),
});
const says = (text: string): Block => lineOf(styled(text));
const quote = (text: string): Block => ({ type: "blockquote", content: [says(text)] });

test("what any reader of Markdown would take for something else is written so that it can't", async () => {
  const projectId = await newProject("Signs");
  await writtenPage(loom, { projectId }, "In C #", [
    { type: "heading", attrs: { level: 1 }, content: [styled("Do it ##")] },
    { type: "heading", attrs: { level: 1 }, content: [styled("C#")] },
    // A list that doesn't start at 1 is none right under words.
    listOf("bulletList", 1, [says("Dig"), listOf("orderedList", 5, [says("Rake")], [says("Sow")])]),
    // Two quotes are two, and so are two lists, with an empty line of the Page between them too.
    listOf("bulletList", 1, [
      says("Said"),
      quote("One"),
      quote("Two"),
      { type: "callout", attrs: { icon: "🌱" }, content: [says("Three")] },
    ]),
    listOf("orderedList", 1, [says("a")], [says("b")]),
    listOf("orderedList", 1, [says("a")]),
    { type: "paragraph" },
    listOf("orderedList", 1, [
      says("a"),
      listOf("orderedList", 1, [says("x")]),
      listOf("orderedList", 1, [says("y")]),
    ]),
    // The end of bold words is none between a sign and a letter.
    lineOf(styled("Note:", "bold"), styled("text, so"), styled("(x)", "italic"), styled("text")),
    lineOf(styled("Note:", "bold"), styled(" text "), styled("(x)", "bold", "italic"), styled(".")),
  ]);
  const { text } = await read({ kind: "project", id: projectId });
  expect(text("In C #.md").trimEnd().replaceAll(/ +$/gm, "")).toBe(
    String.raw`# In C \#

## Do it \##

## C#

- Dig

  5. Rake
  6. Sow

- Said
  > One

  > Two

  > 🌱 Three

1. a
2. b

1) a

1. a
   1. x
   1) y

**Note**:text, so(*x*)text

**Note:** text ***(x)***.`,
  );
});

const newDatabase = (projectId: string, title: string) =>
  loom.client.page.create({ projectId, workspaceId: null, parentId: null, title, database: true });
async function withProperties(
  database: Page,
  names: Record<string, PropertyType>,
): Promise<Record<string, string>> {
  const ids: Record<string, string> = {};
  for await (const { data } of await loom.client.database.subscribe({ databaseId: database.id })) {
    const view = data.setup!.views[0]!.id;
    for (const [name, type] of Object.entries(names)) {
      const added = await loom.client.database.addProperty({
        databaseId: database.id,
        name,
        type,
        ...(name === "Hidden" ? {} : { view }),
      });
      ids[name] = added.property.id;
    }
    break;
  }
  return ids;
}
const newRow = (database: Page, title: string, values: Record<string, StoredValue> = {}) =>
  loom.client.page.create({
    projectId: database.projectId,
    workspaceId: null,
    parentId: database.id,
    title,
    values,
  });

test("a Database is a table of its rows and a CSV, and a row's Properties are at the top of its file", async () => {
  const projectId = await newProject("Library");
  const books = await newDatabase(projectId, "Books");
  const ids = await withProperties(books, {
    Author: "text",
    Pages: "number",
    Read: "checkbox",
    Due: "date",
    // It holds no value, so it is in none of them.
    Lend: "button",
    Hidden: "text",
  });
  await newRow(books, "Empty | one");
  await newRow(books, "Übergabe", {
    [ids["Author"]!]: 'Le Guin, "Ursula"',
    [ids["Pages"]!]: -1200.5,
    [ids["Read"]!]: true,
    [ids["Due"]!]: "2027-01-05",
    [ids["Hidden"]!]: "a *note*",
  });

  const { files, text } = await read({ kind: "project", id: projectId });
  expect(files).toEqual(["Books.csv", "Books.md", "Books/Empty - one.md", "Books/Übergabe.md"]);
  expect(text("Books.md")).toBe(
    `# Books

For a spreadsheet: [Books.csv](Books.csv)

| Title | Author | Pages | Read | Due |
| --- | --- | --- | --- | --- |
| [Übergabe](Books/Übergabe.md) | Le Guin, "Ursula" | -1.200,5 | Yes | 5 Jan 2027 |
| [Empty \\| one](Books/Empty%20-%20one.md) |  |  |  |  |
`,
  );
  expect(text("Books.csv")).toBe(
    [
      "\ufeffTitle,Author,Pages,Read,Due,Hidden",
      'Übergabe,"Le Guin, ""Ursula""",-1200.5,Yes,2027-01-05,a *note*',
      "Empty | one,,,,,",
      "",
    ].join("\r\n"),
  );
  expect(text("Books/Übergabe.md")).toBe(
    `# Übergabe

- **Author:** Le Guin, "Ursula"
- **Pages:** -1.200,5
- **Read:** Yes
- **Due:** 5 Jan 2027
- **Hidden:** a \\*note\\*
`,
  );
  expect(text("Books/Empty - one.md")).toBe("# Empty | one\n");
});

test("what is picked for a row is its name, and what it links to leads there", async () => {
  const projectId = await newProject("Books and people");
  const people = await newDatabase(projectId, "People");
  const ursula = await newRow(people, "Le Guin, Ursula");
  const gone = await newRow(people, "Nobody");
  const elsewhere = await writtenPage(loom, { projectId: await newProject("Afar") }, "Far away");
  const books = await newDatabase(projectId, "Novels");
  const ids = await withProperties(books, {
    State: "status",
    Size: "choice",
    About: "tags",
    By: "pages",
    Site: "web",
  });
  const option = async (name: string, value: string) => {
    const of = { databaseId: books.id, propertyId: ids[name]! };
    return (await loom.client.database.addOption({ ...of, name: value })).option.id;
  };
  const [small, sea, sky] = [
    await option("Size", "Small | thin"),
    await option("About", "Sea"),
    await option("About", "Sky"),
  ];
  await newRow(books, "Empty");
  await newRow(books, "Earthsea", {
    [ids["Size"]!]: small,
    [ids["About"]!]: [sky, sea],
    [ids["By"]!]: [ursula.id, gone.id, elsewhere.id],
    [ids["Site"]!]: "https://www.example.com/a_(b)",
  });
  await loom.client.page.remove({ pageId: gone.id });

  const { text } = await read({ kind: "project", id: projectId });
  const site = String.raw`[example.com/a\_(b)](https://www.example.com/a_\(b\))`;
  expect(text("Novels/Earthsea.md")).toBe(
    `# Earthsea

- **State:** To do
- **Size:** Small | thin
- **About:** Sea, Sky
- **By:** [Le Guin, Ursula](../People/Le%20Guin%2C%20Ursula.md), Nobody, Far away
- **Site:** ${site}
`,
  );
  expect(text("Novels.md").split("\n").slice(-4)).toEqual([
    "| --- | --- | --- | --- | --- | --- |",
    `| [Earthsea](Novels/Earthsea.md) | To do | Small \\| thin | Sea, Sky | [Le Guin, Ursula](People/Le%20Guin%2C%20Ursula.md), Nobody, Far away | ${site} |`,
    "| [Empty](Novels/Empty.md) | To do |  |  |  |  |",
    "",
  ]);
  expect(text("Novels.csv").split("\r\n").slice(1)).toEqual([
    'Earthsea,To do,Small | thin,"Sea, Sky","Le Guin, Ursula, Nobody, Far away",https://www.example.com/a_(b)',
    "Empty,To do,,,,",
    "",
  ]);
});

test("a Template is in no export but its own, and then with all that is in it", async () => {
  const projectId = await newProject("Kitchen");
  const recipes = await newDatabase(projectId, "Recipes");
  await newRow(recipes, "Quince jelly");
  const soup = await writtenPage(loom, { projectId }, "Soup");
  await writtenPage(loom, inside(soup), "Shopping");
  await loom.client.page.create({
    projectId,
    workspaceId: null,
    parentId: recipes.id,
    title: "Any recipe",
    template: true,
  });
  const template = await loom.client.page.saveAsTemplate({ pageId: soup.id });

  const all = ["Recipes.csv", "Recipes.md", "Recipes/Quince jelly.md", "Soup.md"];
  const project = await read({ kind: "project", id: projectId });
  expect(project.files).toEqual([...all, "Soup/Shopping.md"]);
  expect(project.text("Recipes.csv")).not.toContain("Any recipe");
  expect(project.text("Recipes.md")).not.toContain("Any recipe");
  const database = await read({ kind: "page", id: recipes.id });
  expect(database.files).toEqual(["Quince jelly.md", "Recipes.csv", "Recipes.md"]);
  const everything = await read({ kind: "everything" });
  expect(everything.files.filter((path) => path.startsWith("Kitchen/"))).toHaveLength(5);

  const own = await read({ kind: "page", id: template.id });
  expect(own.files).toEqual(["Shopping.md", "Soup.md"]);
});

test("each View is the rows that fit it, in its order, and the CSV has them all", async () => {
  const projectId = await newProject("Errands");
  const jobs = await newDatabase(projectId, "Jobs");
  const databaseId = jobs.id;
  const ids = await withProperties(jobs, { Hours: "number", Due: "date" });
  const due = { property: ids["Due"]!, test: "before-today" } as const;
  await newRow(jobs, "Paint", { [ids["Hours"]!]: 3, [ids["Due"]!]: "2020-01-02" });
  await newRow(jobs, "Sweep", { [ids["Hours"]!]: 1, [ids["Due"]!]: "2999-01-01" });
  await newRow(jobs, "Mow", { [ids["Hours"]!]: 5, [ids["Due"]!]: "2020-01-01" });
  const late = await loom.client.database.addView({ databaseId, name: "Late" });
  const longest = { sorts: [{ property: ids["Hours"]!, down: true }], shown: [ids["Hours"]!] };
  const none = await loom.client.database.addView({ databaseId, name: "Without a day" });
  await loom.client.database.changeView({
    databaseId,
    viewId: late.view.id,
    filters: [due],
    ...longest,
    // After the others, though it was made before.
    before: null,
  });
  await loom.client.database.changeView({
    databaseId,
    viewId: none.view.id,
    filters: [{ property: due.property, test: "empty" }],
  });

  const { text } = await read({ kind: "project", id: projectId });
  expect(text("Jobs.md")).toBe(
    `# Jobs

For a spreadsheet: [Jobs.csv](Jobs.csv)

## Table

| Title | Hours | Due |
| --- | --- | --- |
| [Mow](Jobs/Mow.md) | 5 | 1 Jan 2020 |
| [Sweep](Jobs/Sweep.md) | 1 | 1 Jan 2999 |
| [Paint](Jobs/Paint.md) | 3 | 2 Jan 2020 |

## Without a day

No row fits this filter.

## Late

| Title | Hours |
| --- | --- |
| [Mow](Jobs/Mow.md) | 5 |
| [Paint](Jobs/Paint.md) | 3 |
`,
  );
  expect(text("Jobs.csv").match(/^\w+/gm)).toEqual(["Mow", "Sweep", "Paint"]);
});

test("a grouped table is a table for each group, with the totals under them", async () => {
  const projectId = await newProject("Garden");
  const jobs = await newDatabase(projectId, "Beds");
  const databaseId = jobs.id;
  const ids = await withProperties(jobs, { Hours: "number", Due: "date" });
  const [hours, due] = [ids["Hours"]!, ids["Due"]!];
  await newRow(jobs, "Rake", { [hours]: 3, [due]: "2020-01-02" });
  await newRow(jobs, "Sow", { [hours]: 1.5 });
  await newRow(jobs, "Dig", { [hours]: 2, [due]: "2020-01-30" });
  const add = async (name: string, to: object) => {
    const { view } = await loom.client.database.addView({ databaseId, name });
    await loom.client.database.changeView({ databaseId, viewId: view.id, shown: [hours], ...to });
  };
  const totals = [{ property: hours, total: "sum" as const }];
  await add("By month", { groups: { property: due, step: "month" }, totals });
  await add("Added up", { totals });
  const layout = "figures" as const;
  await add("At a glance", { layout, totals });
  await add("How many", { layout, filters: [{ property: due, test: "empty" }] });
  await add("Drawn", { layout: "chart", groups: { property: due, step: "month" }, totals });

  const { text } = await read({ kind: "project", id: projectId });
  expect(text("Beds.md").split("## By month\n\n")[1]).toBe(`January 2020: 2 rows

| Title | Hours |
| --- | --- |
| [Dig](Beds/Dig.md) | 2 |
| [Rake](Beds/Rake.md) | 3 |

- **Sum of Hours:** 5

No Due: 1 row

| Title | Hours |
| --- | --- |
| [Sow](Beds/Sow.md) | 1,5 |

- **Sum of Hours:** 1,5

All rows:

- **Sum of Hours:** 6,5

## Added up

| Title | Hours |
| --- | --- |
| [Dig](Beds/Dig.md) | 2 |
| [Sow](Beds/Sow.md) | 1,5 |
| [Rake](Beds/Rake.md) | 3 |

- **Sum of Hours:** 6,5

## At a glance

- **Hours:** 6,5

## How many

- **Rows:** 1

## Drawn

| Month | Hours |
| --- | --- |
| January 2020 | 5 |

1 row has no Due and isn't drawn.
`);
});

const view = (database: string, setup: Partial<ViewBlockSettings> = {}): Block => ({
  type: "view",
  attrs: { database, ...setup },
});

test("what Formulas give is written out as it is on that day, errors too, and nothing of a Property in the Trash", async () => {
  const projectId = await newProject("Shopping");
  const parts = await newDatabase(projectId, "Parts");
  const databaseId = parts.id;
  const ids = await withProperties(parts, { Price: "number", Amount: "number", Shop: "text" });
  const named = (line: string) =>
    line.replaceAll(/\[(\w+)\]/g, (_, name: string) => `{property:${ids[name]!}}`);
  const formula = async (name: string, line: string) =>
    (
      await loom.client.database.addProperty({
        databaseId,
        name,
        type: "formula",
        formula: named(line),
      })
    ).property.id;
  const total = await formula("Total", "[Price]*[Amount]");
  await formula("Each", "[Price]/[Amount]");
  const isDear = await formula("Dear", "[Price]*[Amount]>5");
  await formula("Ordered", "DATE(2026,12,[Amount]+1)");
  const held = (price: number, amount: number) => ({
    [ids["Price"]!]: price,
    [ids["Amount"]!]: amount,
    [ids["Shop"]!]: "Weber",
  });
  await newRow(parts, "Screw", held(2, 4));
  await newRow(parts, "Hinge", held(3, 0));
  await loom.client.database.removeProperty({ databaseId, propertyId: ids["Shop"]! });
  await loom.client.database.renameTitle({ databaseId, name: "Part" });
  const dear = await loom.client.database.addView({ databaseId, name: "Dear" });
  await loom.client.database.changeView({
    databaseId,
    viewId: dear.view.id,
    filters: [{ property: isDear, test: "ticked" }],
    shown: [total],
  });

  await writtenPage(loom, { projectId }, "To buy", [
    view(databaseId, { filters: [{ property: isDear, test: "ticked" }], shown: [total] }),
  ]);
  await writtenPage(loom, { projectId }, "To compare", [
    view(databaseId, {
      layout: "figures",
      totals: [{ property: "title", total: "count" }],
      more: [{ ...viewSettings.parse({ shown: [total] }), name: "All of it" }],
    }),
  ]);

  const { text } = await read({ kind: "project", id: projectId });
  expect(text("Parts.csv").trim().split(/\r?\n/)).toEqual([
    "Part,Price,Amount,Total,Each,Dear,Ordered",
    "Hinge,3,0,0,#DIV/0!,No,2026-12-01",
    "Screw,2,4,8,0.5,Yes,2026-12-05",
  ]);
  expect(text("Parts.md")).toContain(`## Dear

| Part | Total |
| --- | --- |
| [Screw](Parts/Screw.md) | 8 |
`);
  expect(text("To buy.md")).toContain(`[Parts](Parts.md)

| Part | Total |
| --- | --- |
| [Screw](Parts/Screw.md) | 8 |
`);
  expect(text("To compare.md")).toContain(`[Parts](Parts.md)

Figures

- **Rows:** 2

All of it

| Part | Total |
`);
  expect(text("Parts/Hinge.md")).toBe(`# Hinge

- **Price:** 3
- **Amount:** 0
- **Total:** 0
- **Each:** #DIV/0!
- **Dear:** No
- **Ordered:** 1 Dec 2026
`);
});

test("a Formula that reads another Database is written out, though that one isn't exported", async () => {
  const projectId = await newProject("Plans");
  const specs = await newDatabase(projectId, "Specs");
  const tasks = await newDatabase(await newProject("Work"), "Tasks");
  const { Hours: hours } = await withProperties(tasks, { Hours: "number" });
  const { property: spec } = await loom.client.database.addProperty({
    databaseId: tasks.id,
    name: "Spec",
    type: "pages",
  });
  await loom.client.database.changeProperty({
    databaseId: tasks.id,
    propertyId: spec.id,
    linksTo: specs.id,
  });
  await loom.client.database.addProperty({
    databaseId: specs.id,
    name: "Hours",
    type: "formula",
    formula: `SUM({linked:${spec.id}}.{property:${hours!}})`,
  });
  const search = await newRow(specs, "Search");
  await newRow(tasks, "Rank", { [hours!]: 3, [spec.id]: [search.id] });
  await newRow(tasks, "Read", { [hours!]: 4, [spec.id]: [search.id] });

  const { text } = await read({ kind: "project", id: projectId });
  expect(text("Specs.csv").trim().split(/\r?\n/)).toEqual(["Title,Hours", "Search,7"]);
});

test("a View in a Page is its rows as that Page sees them, also of a Database that stays out", async () => {
  const projectId = await newProject("Spring");
  const jobs = await newDatabase(projectId, "Jobs");
  const ids = await withProperties(jobs, { Hours: "number", Spec: "pages" });
  const gone = await newDatabase(projectId, "Old jobs");
  await loom.client.page.remove({ pageId: gone.id });
  const spring = await writtenPage(loom, { projectId }, "Spring", [
    lineOf(styled("To do:")),
    view(jobs.id, {
      layout: "board",
      filters: [{ property: ids["Spec"]!, test: "this-page" }],
      sorts: [{ property: ids["Hours"]!, down: true }],
      shown: [ids["Hours"]!],
    }),
    {
      type: "bulletList",
      content: [
        {
          type: "listItem",
          content: [
            lineOf(styled("None")),
            view(jobs.id, {
              filters: [{ property: ids["Hours"]!, test: "empty" }],
              shown: [],
            }),
          ],
        },
      ],
    },
    view(gone.id),
    view(nobody),
  ]);
  const ofSpring = { [ids["Spec"]!]: [spring.id] };
  await newRow(jobs, "Sow", { ...ofSpring, [ids["Hours"]!]: 1 });
  await newRow(jobs, "Rake", { [ids["Hours"]!]: 2 });
  await newRow(jobs, "Dig", { ...ofSpring, [ids["Hours"]!]: 3 });

  const alone = await read({ kind: "page", id: spring.id });
  expect(alone.files).toEqual(["Spring.md"]);
  expect(alone.text("Spring.md")).toBe(`# Spring

To do:

Jobs

| Title | Hours |
| --- | --- |
| Dig | 3 |
| Sow | 1 |

- None

  Jobs

  No row fits this filter.

This View's Database, “Old jobs”, was deleted.

This View's Database was deleted.
`);

  const whole = await read({ kind: "project", id: projectId });
  expect(whole.text("Spring.md")).toContain("\n[Jobs](Jobs.md)\n");
  expect(whole.text("Spring.md")).toContain("| [Dig](Jobs/Dig.md) | 3 |");
});

test("a board says of each card which column it stands in, shown on it or not", async () => {
  const projectId = await newProject("Autumn");
  const jobs = await newDatabase(projectId, "Chores");
  const ids = await withProperties(jobs, { Hours: "number", State: "status" });
  const [hours, state] = [ids["Hours"]!, ids["State"]!];
  await newRow(jobs, "Prune", { [hours]: 2 });
  const board = { layout: "board" as const, by: state };
  const page = await writtenPage(loom, { projectId }, "Autumn", [
    view(jobs.id, { ...board, shown: [hours] }),
    view(jobs.id, { ...board, shown: [hours, state] }),
    // Without columns it is a table, which shows what it shows.
    view(jobs.id, { by: state, shown: [hours] }),
  ]);
  const { text } = await read({ kind: "page", id: page.id });
  const tables = text("Autumn.md").split("Chores\n\n").slice(1);
  expect(tables.map((table) => table.trim().split("\n"))).toEqual([
    ["| Title | State | Hours |", "| --- | --- | --- |", "| Prune | To do | 2 |"],
    ["| Title | Hours | State |", "| --- | --- | --- |", "| Prune | 2 | To do |"],
    ["| Title | Hours |", "| --- | --- |", "| Prune | 2 |"],
  ]);
});

test("a board is the table of its cards, column by column, with what its columns say", async () => {
  const projectId = await newProject("Boat");
  const boat = await writtenPage(loom, { projectId }, "Boat");
  const jobs = await loom.client.page.create({
    ...inside(boat),
    workspaceId: null,
    title: "Boat jobs",
    database: true,
  });
  const ids = await withProperties(jobs, { State: "status", Hours: "number", Hidden: "text" });
  const databaseId = jobs.id;
  const doing = await loom.client.database.addOption({
    databaseId,
    propertyId: ids["State"]!,
    name: "Being done",
    part: "doing",
  });
  const inDoing = { [ids["State"]!]: doing.option.id };
  await newRow(jobs, "Oars", { [ids["Hours"]!]: 1 });
  await newRow(jobs, "Sail", { ...inDoing, [ids["Hours"]!]: 2, [ids["Hidden"]!]: "Not here" });
  await newRow(jobs, "Mast", { [ids["Hours"]!]: 3 });
  const board: Partial<ViewSettings> = {
    layout: "board",
    by: ids["State"]!,
    folded: [doing.option.id],
    sorts: [{ property: ids["Hours"]!, down: true }],
    shown: [ids["Hours"]!],
  };
  await writtenPage(loom, { projectId }, "Board", [view(databaseId, board)]);

  const { text } = await read({ kind: "project", id: projectId });
  expect(text("Board.md")).toBe(`# Board

[Boat jobs](Boat/Boat%20jobs.md)

| Title | State | Hours |
| --- | --- | --- |
| [Mast](Boat/Boat%20jobs/Mast.md) | To do | 3 |
| [Oars](Boat/Boat%20jobs/Oars.md) | To do | 1 |
| [Sail](Boat/Boat%20jobs/Sail.md) | Being done | 2 |
`);
  expect(text("Boat/Boat jobs.csv").split("\r\n").slice(1, 4)).toEqual([
    "Mast,To do,3,",
    "Sail,Being done,2,Not here",
    "Oars,To do,1,",
  ]);
});

test("a calendar is the table of its rows, day by day, and last those without one", async () => {
  const projectId = await newProject("Visits");
  const visits = await newDatabase(projectId, "Visits");
  const ids = await withProperties(visits, { On: "date", With: "text" });
  const [on, by] = [ids["On"]!, ids["With"]!];
  await newRow(visits, "Dentist", { [on]: "2027-02-03", [by]: "Kim" });
  await newRow(visits, "Some day");
  await newRow(visits, "Optician", { [on]: "2027-01-20" });
  const page = await writtenPage(loom, { projectId }, "Spring", [
    view(visits.id, { layout: "calendar", on, shown: [by] }),
  ]);
  const { text } = await read({ kind: "page", id: page.id });
  expect(text("Spring.md").trim().split("\n").slice(-5)).toEqual([
    "| Title | On | With |",
    "| --- | --- | --- |",
    expect.stringMatching(/^\| Optician \| 20 Jan 2027 \|/),
    "| Dentist | 3 Feb 2027 | Kim |",
    expect.stringMatching(/^\| Some day \|/),
  ]);
});

test("a View in a list, with any sign in its cells, stays one table of all its rows", async () => {
  const projectId = await newProject("Signs");
  const jobs = await newDatabase(projectId, "Jobs | all");
  const ids = await withProperties(jobs, { Note: "text", Site: "web", By: "pages" });
  const by = await writtenPage(loom, { projectId }, "Ann | Bo");
  await newRow(jobs, "a | b", {
    [ids["Note"]!]: "one\ntwo | `three | 3` \\| <br> *x*",
    [ids["Site"]!]: "https://example.com/a|b?c=d|e",
    [ids["By"]!]: [by.id],
  });
  for (let number = 11; number >= 1; number -= 1) await newRow(jobs, `Job ${number}`);
  const all = view(jobs.id, {
    // No Property has this id any more, so it counts for nothing.
    filters: [
      { property: nobody, test: "filled" },
      { property: ids["Site"]!, test: "empty" },
    ],
    match: "any",
    shown: [nobody],
  });
  const signs = view(jobs.id, {
    filters: [{ property: ids["Site"]!, test: "filled" }],
    shown: [ids["By"]!, ids["Site"]!, ids["Note"]!],
  });
  await writtenPage(loom, { projectId }, "Lists", [
    {
      type: "bulletList",
      content: [{ type: "listItem", content: [lineOf(styled("Signs")), signs, all] }],
    },
    "After",
  ]);

  const { text } = await read({ kind: "project", id: projectId });
  const lines = text("Lists.md").split("\n");
  expect(lines.filter((written) => written.includes("example.com"))).toEqual([
    String.raw`  | [a \| b](Jobs%20-%20all/a%20-%20b.md) | [Ann \| Bo](Ann%20-%20Bo.md) | [example.com/a\|b?c=d\|e](https://example.com/a\|b?c=d\|e) | one two \| \`three \| 3\` \\\| &lt;br&gt; \*x\* |`,
  ]);
  const second = lines.lastIndexOf("  [Jobs | all](Jobs%20-%20all.md)");
  expect(lines.slice(second + 1).map((written) => written.trim())).toEqual([
    "",
    "| Title |",
    "| --- |",
    ...Array.from(
      { length: 11 },
      (_, index) => `| [Job ${index + 1}](Jobs%20-%20all/Job%20${index + 1}.md) |`,
    ),
    "",
    "After",
    "",
  ]);
});

test("no cell of a CSV is a formula, and a Database without rows says so", async () => {
  const projectId = await newProject("Formulas");
  const sums = await newDatabase(projectId, "Sums");
  const ids = await withProperties(sums, { "=1+1": "text", Note: "text" });
  const titles = ["=HYPERLINK(1)", "+49 170", "-3", "@home", "a;b", "=1,2", "plain"];
  for (const title of titles.toReversed()) await newRow(sums, title, { [ids["Note"]!]: title });
  await newDatabase(projectId, "Empty");
  const { text } = await read({ kind: "project", id: projectId });
  expect(text("Sums.csv").split("\r\n")).toEqual([
    "\ufeffTitle,'=1+1,Note",
    "'=HYPERLINK(1),,'=HYPERLINK(1)",
    "'+49 170,,'+49 170",
    "'-3,,'-3",
    "'@home,,'@home",
    '"a;b",,"a;b"',
    `"'=1,2",,"'=1,2"`,
    "plain,,plain",
    "",
  ]);
  expect(text("Empty.md")).toContain("No rows.");
});

test("names no system takes, and two that would be one, are changed, and the links with them", async () => {
  const projectId = await newProject("..");
  const named = [
    ["", "Untitled"],
    ["..", "Untitled 2"],
    ["../../outside", "outside"],
    ["C:\\temp\\x", "C--temp-x"],
    ["CON", "CON_"],
    ["nul.txt", "nul_.txt"],
    ["What <now>? *Really*. ", "What now Really"],
    ['The "plan" 1/2 | b', "The 'plan' 1-2 - b"],
    ["Tasks", "Tasks"],
    ["tasks", "tasks 2"],
    ["TASKS", "TASKS 3"],
    ["Tasks 2", "Tasks 2 2"],
    // Its folder, had it one, would be the file of "Tasks".
    ["Tasks.md", "Tasks.md 2"],
    ["files", "files 2"],
    ["Straße", "Straße"],
    ["STRASSE", "STRASSE 2"],
    // One letter, and a letter with its sign after it.
    ["Caf\u00e9", "Caf\u00e9"],
    ["Cafe\u0301", "Caf\u00e9 2"],
    ["Bill\u202egnp.exe", "Billgnp.exe"],
    ["tab\there", "tab here"],
    [`${"x".repeat(68)}👩‍👩‍👧‍👦 and more`, "x".repeat(68)],
    ["👩‍👩‍👧‍👦 Family", "👩‍👩‍👧‍👦 Family"],
  ] as const;
  const pages: Page[] = [];
  // The newest is on top, and the first one keeps its name.
  for (const [title] of named.toReversed()) {
    pages.unshift(await writtenPage(loom, { projectId }, title.replace("\t", " ")));
  }
  const list = await writtenPage(
    loom,
    { projectId },
    "The list",
    pages.map(({ id }) => lineOf(linkTo(id))),
  );
  const folder = newFolder();
  const status = await exported({ kind: "project", id: projectId }, folder);
  // A Project called ".." is one more title: nothing it says leads out of the folder.
  expect(status.folder).toBe(join(folder, "Untitled"));
  expect(readdirSync(folder)).toEqual(["Untitled"]);
  expect(readdirSync(status.folder!).toSorted()).toEqual(
    [...named.map(([, name]) => `${name}.md`), `${list.title}.md`].toSorted(),
  );
  const links = readFileSync(join(status.folder!, "The list.md"), "utf8").matchAll(/\]\((.*)\)$/gm);
  expect([...links].map(([, address]) => decodeURIComponent(address!))).toEqual(
    named.map(([, name]) => `${name}.md`),
  );
});

test("Pages deep in others stay within what a path may be, and are named where they were", async () => {
  const projectId = await newProject("Deep");
  let page = await writtenPage(loom, { projectId }, `0 ${"long ".repeat(12)}`);
  const all = [page];
  for (let depth = 1; depth < 8; depth += 1) {
    page = await writtenPage(loom, inside(page), `${depth} ${"long ".repeat(12)}`);
    all.push(page);
  }
  const { files, text } = await read({ kind: "project", id: projectId });
  expect(files).toHaveLength(all.length);
  expect(Math.max(...files.map(({ length }) => length))).toBeLessThan(200);
  const moved = files.filter((path) => text(path).includes("Pages inside:"));
  expect(moved.length).toBeGreaterThan(0);
  for (const path of moved) {
    const [, address] = /Pages inside: \[.*\]\((.*)\)/.exec(text(path))!;
    const to = join(dirname(path), decodeURIComponent(address!)).replaceAll("\\", "/");
    expect(files).toContain(to);
  }
});

test("pictures and files lie in one folder by their own names, and one that is missing is named", async () => {
  const projectId = await newProject("Kitchen");
  const [one, two] = [
    await send(server, loom, "first picture"),
    await send(server, loom, "second picture"),
  ];
  const lost = await send(server, loom, "lost for good");
  const page = await writtenPage(loom, { projectId }, "Kitchen", [
    picture(one, "photo 1.jpg", "The [old] sink") as Block,
    picture(two, "Photo 1.JPG") as Block,
    file(one, "photo 1.jpg") as Block,
    file(two, "../../plan.pdf") as Block,
    picture(lost, "gate.jpg", "The gate") as Block,
  ]);
  await writtenPage(loom, inside(page), "Inside", [picture(one, "photo 1.jpg") as Block]);
  rmSync(join(server.dataDir, "attachments", lost));

  const { folder, missing } = await exported({ kind: "project", id: projectId });
  expect(missing).toBe(1);
  expect(filesIn(folder!)).toEqual([
    "Kitchen.md",
    "Kitchen/Inside.md",
    "files/Photo 1 2.JPG",
    "files/photo 1.jpg",
    "files/plan.pdf",
  ]);
  const text = (path: string) => readFileSync(join(folder!, path), "utf8");
  expect(text("files/photo 1.jpg")).toBe("first picture");
  expect(text("files/Photo 1 2.JPG")).toBe("second picture");
  expect(text("Kitchen.md").split("\n\n")).toEqual([
    "# Kitchen",
    "![The \\[old\\] sink](files/photo%201.jpg)",
    "*The \\[old\\] sink*",
    "![Photo 1.JPG](files/Photo%201%202.JPG)",
    "[photo 1.jpg](files/photo%201.jpg) (1 KB)",
    "[../../plan.pdf](files/plan.pdf) (1 KB)",
    "*gate.jpg is missing from Loom.*",
    "*The gate*\n",
  ]);
  expect(text("Kitchen/Inside.md")).toContain("(../files/photo%201.jpg)");
});

test("a Page whose text can't be read is named, and all the rest is there", async () => {
  const projectId = await newProject("Cellar");
  const wines = await newDatabase(projectId, "Wines");
  const ids = await withProperties(wines, { Shelf: "number" });
  const red = await newRow(wines, "Red", { [ids["Shelf"]!]: 7 });
  await writtenPage(loom, inside(red), "Tasted", ["Like plums"]);
  await writtenPage(loom, { projectId }, "Shelves", [
    lineOf(styled("Of "), linkOf({ kind: "page", id: red.id })),
    view(wines.id, { shown: [ids["Shelf"]!] }),
  ]);
  const db = new DatabaseSync(join(server.dataDir, "loom.db"));
  db.prepare("UPDATE pages SET doc = ? WHERE id = ?").run('{"type":"hologram"}', red.id);
  db.close();

  const { state, folder, unread, pages, missing } = await exported({
    kind: "project",
    id: projectId,
  });
  expect({ state, unread, missing }).toEqual({ state: "done", unread: ["Red"], missing: 0 });
  expect(pages).toEqual({ done: 4, all: 4 });
  const text = (path: string) => readFileSync(join(folder!, path), "utf8");
  expect(text("Wines/Red.md")).toBe(
    "# Red\n\n- **Shelf:** 7\n\nThe text of this Page is missing: Loom couldn't read it.\n",
  );
  expect(text("Wines/Red/Tasted.md")).toContain("Like plums");
  expect(text("Shelves.md")).toContain("Of [Red](Wines/Red.md)");
  expect(text("Shelves.md")).toContain("| [Red](Wines/Red.md) | 7 |");
});

test("a picture whose name is as long as a name can be is there too", async () => {
  const projectId = await newProject("Long names");
  const photo = await send(server, loom, "a photo");
  // Three bytes for each letter, in the ending too.
  const name = `${"語".repeat(80)}.${"語".repeat(16)}`;
  await writtenPage(loom, { projectId }, "Page", [
    picture(photo, name) as Block,
    picture(photo, `${"語".repeat(81)}.${"語".repeat(16)}`) as Block,
  ]);
  const { files } = await read({ kind: "project", id: projectId });
  expect(files).toHaveLength(3);
  for (const path of files.slice(1)) expect(path).toMatch(/^files\/語+( 2)?\.語{16}$/);
});

test("a link to a Workspace or a chat is its name, one to a file its path of today", async () => {
  const repo = await makeRepo("sail", "main", outside);
  mkdirSync(join(repo, "src"));
  writeFileSync(join(repo, "src", "mast.ts"), "one\ntwo\nthree\nfour\n".repeat(5));
  const git = (...args: string[]) =>
    runGit(["-c", "user.name=Loom Test", "-c", "user.email=test@loom.invalid", ...args], {
      cwd: repo,
      kind: "write",
    });
  await git("add", "-A");
  await git("commit", "-m", "Mast");
  const { id: projectId } = await loom.client.project.add({ name: "Sail", path: repo });
  const work = await loom.client.workspace.create({ projectId, name: "Rigging" });
  const chat = await loom.client.session.create({ projectId, text: "Which rope" });
  const wide = await loom.client.session.create({ projectId: null, text: "What is due" });
  const mast = { kind: "file", projectId, path: "src/mast.ts" } as const;
  const sail = await writtenPage(loom, { projectId }, "Sail", [
    lineOf(
      linkOf({ kind: "workspace", id: work.id }),
      styled(" and "),
      linkOf({ kind: "chat", id: chat.id }),
    ),
    lineOf(linkOf({ ...mast, lines: null })),
    lineOf(linkOf({ ...mast, lines: { from: 2, to: 3 } })),
    lineOf(
      linkOf({ kind: "chat", id: nobody }),
      styled(", "),
      linkOf({ kind: "chat", id: wide.id }),
    ),
  ]);
  await writtenPage(loom, { projectId, workspaceId: work.id }, "Notes");
  await git("mv", "src/mast.ts", "src/main mast.ts");
  await git("commit", "-m", "Rename it");

  const { files, text } = await read({ kind: "project", id: projectId });
  expect(files).toEqual(["Rigging/Notes.md", "Sail.md"]);
  expect(text("Sail.md").split("\n\n")).toEqual([
    "# Sail",
    "Rigging and Which rope",
    "src/main mast.ts",
    "src/main mast.ts:2–3",
    "Deleted chat, What is due\n",
  ]);
  // In a copy the first two lead into Loom.
  const [project, workspace] = [`/projects/${projectId}`, `/workspaces/${work.id}`];
  expect((await copied(sail)).split("\n\n")).toEqual([
    "# Sail",
    `[Rigging](${leadingTo(project + workspace)}) and [Which rope](${leadingTo(`/chats/${chat.id}`)})`,
    "src/main mast.ts",
    "src/main mast.ts:2–3",
    `Deleted chat, [What is due](${leadingTo(`/chats/${wide.id}`)})\n`,
  ]);
});

test("everything is a folder for each Project with Pages, and links lead from one to another", async () => {
  const own = await spawnServer(["--agent", "fake"]);
  const { client, ...mine } = await connectClient(own);
  try {
    const at = { client, ...mine };
    const [one, two] = [
      (await client.project.add({ name: "House" })).id,
      (await client.project.add({ name: "house" })).id,
    ];
    await client.project.add({ name: "Without Pages" });
    const roof = await writtenPage(at, { projectId: one }, "Roof");
    await writtenPage(at, { projectId: two }, "Tiles", [lineOf(linkTo(roof.id))]);
    const folder = newFolder();
    const started = await client.export.start({
      as: "markdown",
      of: { kind: "everything" },
      folder,
    });
    if (!started.began) throw new Error("There is nothing yet");
    for await (const { data } of await client.export.status()) if (data?.state === "done") break;
    const files = filesIn(folder);
    expect(files).toHaveLength(2);
    expect(files.map((path) => path.toLowerCase())).toEqual([
      expect.stringMatching(/^loom\/house( 2)?\/(roof|tiles)\.md$/),
      expect.stringMatching(/^loom\/house( 2)?\/(roof|tiles)\.md$/),
    ]);
    const tiles = files.find((path) => path.endsWith("Tiles.md"))!;
    const [, address] = /\]\((.*)\)/.exec(readFileSync(join(folder, tiles), "utf8"))!;
    const to = join(dirname(tiles), decodeURIComponent(address!)).replaceAll("\\", "/");
    expect(to).toBe(files.find((path) => path.endsWith("Roof.md")));
  } finally {
    mine.close();
    await own.stop();
  }
});

test("it is of Loom as it was when it began, whatever changes meanwhile", async () => {
  const projectId = await newProject("Orchard");
  const pages: Page[] = [];
  for (let index = 0; index < 150; index += 1) {
    pages.push(await writtenPage(loom, { projectId }, `Tree ${index}`, [`Says ${index}`]));
  }
  const folder = newFolder();
  const started = await loom.client.export.start({
    as: "markdown",
    of: { kind: "project", id: projectId },
    folder,
  });
  if (!started.began) throw new Error("There is nothing yet");
  expect(started.status.pages).toEqual({ done: 0, all: 150 });
  await Promise.all([
    ...pages.slice(0, 75).map(({ id }) => loom.client.page.remove({ pageId: id })),
    ...pages.slice(75).map(({ id }) => loom.client.page.setIcon({ pageId: id, icon: "🌲" })),
  ]);
  const status = await over(started.status.id);
  expect(status).toMatchObject({ state: "done", pages: { done: 150, all: 150 } });
  expect(filesIn(status.folder!)).toEqual(pages.map(({ title }) => `${title}.md`).toSorted());
  expect(readFileSync(join(status.folder!, "Tree 3.md"), "utf8")).toBe("# Tree 3\n\nSays 3\n");
});

test("a folder that is there stays as it is, and the export takes another name only when told to", async () => {
  const projectId = await newProject("Attic");
  await writtenPage(loom, { projectId }, "Attic");
  const of = { kind: "project", id: projectId } as const;
  const folder = newFolder();
  mkdirSync(join(folder, "Attic"));
  // An empty one too, and one whose name only looks taken by its case.
  mkdirSync(join(folder, "Attic 2"));
  const asked = await loom.client.export.start({ as: "markdown", of, folder });
  expect(asked).toEqual({ began: false, folder: join(folder, "Attic"), free: "Attic 3" });
  expect(readdirSync(folder).toSorted()).toEqual(["Attic", "Attic 2"]);

  const again = await loom.client.export.start({ as: "markdown", of, folder, anyName: true });
  if (!again.began) throw new Error("It has a free name");
  expect((await over(again.status.id)).folder).toBe(join(folder, "Attic 3"));
  expect(readdirSync(folder).toSorted()).toEqual(["Attic", "Attic 2", "Attic 3"]);
  expect(readdirSync(join(folder, "Attic"))).toEqual([]);
  expect(readdirSync(join(folder, "Attic 2"))).toEqual([]);
});

/** A Project whose export takes a while: a large file is in it by a hundred names. */
async function large(name: string): Promise<ExportOf> {
  const projectId = await newProject(name);
  const film = Buffer.alloc(50_000_000);
  const id = idOf(film);
  mkdirSync(join(server.dataDir, "attachments"), { recursive: true });
  writeFileSync(join(server.dataDir, "attachments", id), film);
  const files = Array.from({ length: 100 }, (_, index) => file(id, `film ${index}.mp4`) as Block);
  await writtenPage(loom, { projectId }, name, files);
  return { kind: "project", id: projectId };
}

test("one that is stopped leaves nothing, says so in every window, and makes room for the next", async () => {
  const of = await large("Films");
  const folder = newFolder();
  const started = await loom.client.export.start({ as: "markdown", of, folder });
  if (!started.began) throw new Error("There is nothing yet");
  const { id } = started.status;
  // It shows how far it is, under a name that says it isn't whole.
  for await (const { data } of await loom.client.export.status()) if (data!.size > 0) break;
  expect(readdirSync(folder)).toEqual(["Films (unfinished)"]);
  const small = await newProject("Small");
  await writtenPage(loom, { projectId: small }, "Small");
  const next = { as: "markdown", of: { kind: "project", id: small }, folder } as const;
  await expect(loom.client.export.start(next)).rejects.toMatchObject({ code: "CONFLICT" });

  const other = await connectClient(server);
  // The window that began it may be closed: it goes on, and any other can stop it.
  expect(await other.client.export.stop({ id })).toMatchObject({ state: "stopped", left: null });
  other.close();
  expect(await over(id)).toMatchObject({ state: "stopped", folder: null });
  expect(readdirSync(folder)).toEqual([]);
  expect((await exported(next.of, folder)).state).toBe("done");
});

/** Fetches the zip file as a browser does. */
const fetchZip = (id: string, signal?: AbortSignal) =>
  fetch(`http://127.0.0.1:${server.port}${exportFileUrl(id)}`, {
    headers: { cookie: server.cookie },
    ...(signal ? { signal } : {}),
  });
async function began(of: ExportOf): Promise<string> {
  const started = await loom.client.export.start({ as: "markdown", of });
  if (!started.began) throw new Error("A zip file has no folder in its way");
  return started.status.id;
}

test("one that is stopped has no say in the next, however late it ends", async () => {
  const of = await large("Spools");
  const small = await newProject("Next");
  await writtenPage(loom, { projectId: small }, "Next");
  const first = await began(of);
  await (await fetchZip(first)).body!.getReader().read();
  const stopped = loom.client.export.stop({ id: first });
  const next = await began({ kind: "project", id: small });
  await stopped;
  expect(await statusNow()).toMatchObject({ id: next, state: "running", size: 0 });
  expect((await fetchZip(next)).status).toBe(200);
  expect((await over(next)).state).toBe("done");
});

test("what became of it is known only while its folder can be reached", async () => {
  const of = await large("Slides");
  const [drive, folder] = [newFolder(), join(newFolder(), "drive")];
  symlinkSync(drive, folder, "junction");
  const started = await loom.client.export.start({ as: "markdown", of, folder });
  if (!started.began) throw new Error("There is nothing yet");
  for await (const { data } of await loom.client.export.status()) if (data!.size > 0) break;
  // As if the drive was pulled out: Windows moves no folder in which a file is written.
  unlinkSync(folder);
  expect(await over(started.status.id)).toMatchObject({
    state: "failed",
    why: "The folder isn't there.",
    left: { folder: join(folder, "Slides (unfinished)"), seen: false },
  });
});

/** Windows and root look into any folder, so that syncing one doesn't fail there. */
const looksAnywhere = (() => {
  const folder = mkdtempSync(join(tmpdir(), "loom-export-"));
  try {
    chmodSync(folder, 0o300);
    readdirSync(folder);
    return true;
  } catch {
    return false;
  } finally {
    rmdirSync(folder);
  }
})();
test.skipIf(looksAnywhere)(
  "one that has its name is done, also where a folder can't be synced",
  async () => {
    const projectId = await newProject("Drop box");
    await writtenPage(loom, { projectId }, "Drop box");
    const folder = newFolder();
    chmodSync(folder, 0o300);
    const status = await exported({ kind: "project", id: projectId }, folder);
    chmodSync(folder, 0o700);
    expect(status).toMatchObject({ state: "done", folder: join(folder, "Drop box"), left: null });
    expect(filesIn(folder)).toEqual(["Drop box/Drop box.md"]);
  },
);

test("one that waits for git is stopped at once", async () => {
  const git = await standInGit(newFolder());
  const own = await spawnServer(["--agent", "fake"], { env: { PATH: git.path } });
  const mine = await connectClient(own);
  try {
    const repo = await makeRepo("ropes", "main", outside);
    const { id: projectId } = await mine.client.project.add({ name: "Ropes", path: repo });
    const gone = { kind: "file", projectId, path: "gone.ts", lines: null } as const;
    await writtenPage(mine, { projectId }, "Ropes", [lineOf(linkOf(gone))]);
    const of = { kind: "project", id: projectId } as const;
    await git.holdUp();
    const started = await mine.client.export.start({ as: "markdown", of, folder: newFolder() });
    if (!started.began) throw new Error("There is nothing yet");
    await vi.waitFor(() => expect(git.asked().join("\n")).toContain(" log "), 5_000);
    const asked = performance.now();
    const status = await mine.client.export.stop({ id: started.status.id });
    expect(status).toMatchObject({ state: "stopped", left: null });
    expect(performance.now() - asked).toBeLessThan(3_000);
  } finally {
    git.goOn();
    mine.close();
    await own.stop();
  }
});

test("a folder that can't be written to, or is Loom's own, is refused with why", async () => {
  const projectId = await newProject("Porch");
  const of = { kind: "project", id: projectId } as const;
  await expect(
    loom.client.export.start({ as: "markdown", of, folder: newFolder() }),
  ).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
  await writtenPage(loom, { projectId }, "Porch");
  const inLoom = join(server.dataDir, "attachments");
  mkdirSync(inLoom, { recursive: true });
  const link = join(newFolder(), "link");
  symlinkSync(server.dataDir, link, "junction");
  const linked = [link, join(link, "attachments")];
  for (const folder of [server.dataDir, inLoom, ...linked, join(outside, "nowhere"), "relative"]) {
    await expect(loom.client.export.start({ as: "markdown", of, folder })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  }
});

test("a browser gets one zip file with the same in it, and once", async () => {
  const projectId = await newProject("Übung");
  const photo = await send(server, loom, "a photo");
  const page = await writtenPage(loom, { projectId }, "Plan", [picture(photo, "a.jpg") as Block]);
  await writtenPage(loom, inside(page), "Später");
  const id = await began({ kind: "project", id: projectId });

  const path = exportFileUrl(id);
  expect((await rawRequest(server.port, { path })).status).toBe(401);
  const head = await rawRequest(server.port, {
    path,
    method: "HEAD",
    headers: { cookie: server.cookie },
  });
  expect(head.status).toBe(200);
  const response = await fetchZip(id);
  expect(response.headers.get("content-type")).toBe("application/zip");
  expect(response.headers.get("content-disposition")).toContain("filename*=UTF-8''%C3%9Cbung.zip");
  const files = readZip(Buffer.from(await response.arrayBuffer()));
  expect([...files.keys()]).toEqual(["Übung/files/a.jpg", "Übung/Plan.md", "Übung/Plan/Später.md"]);
  expect(files.get("Übung/files/a.jpg")!.toString()).toBe("a photo");
  expect(files.get("Übung/Plan/Später.md")!.toString()).toBe("# Später\n");
  expect(await over(id)).toMatchObject({ state: "done", into: null, folder: null });
  expect((await fetchZip(id)).status).toBe(404);
});

test("a zip file that is stopped or cut off never looks whole", async () => {
  const of = await large("Tapes");
  const stopped = await began(of);
  const body = (await fetchZip(stopped)).body!.getReader();
  await body.read();
  await loom.client.export.stop({ id: stopped });
  const toItsEnd = async () => {
    while (!(await body.read()).done);
  };
  await expect(toItsEnd()).rejects.toThrow("terminated");
  expect(await over(stopped)).toMatchObject({ state: "stopped" });

  // The person cancels the download in the browser instead.
  const cut = await began(of);
  const browser = new AbortController();
  await (await fetchZip(cut, browser.signal)).body!.getReader().read();
  browser.abort();
  expect(await over(cut)).toMatchObject({ state: "failed", why: "The download was cut off." });
  // Nothing of it is in the way of the next.
  await loom.client.export.stop({ id: await began(of) });
});

/** Last, as it closes the server all of these share. */
test("one under way as Loom closes leaves nothing", async () => {
  const folder = newFolder();
  await loom.client.export.start({ as: "markdown", of: await large("Reels"), folder });
  for await (const { data } of await loom.client.export.status()) if (data!.size > 0) break;
  expect(readdirSync(folder)).toEqual(["Reels (unfinished)"]);
  loom.close();
  await server.stop();
  expect(readdirSync(folder)).toEqual([]);
});
