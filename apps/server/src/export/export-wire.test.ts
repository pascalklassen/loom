// Exports over the wire: a window asks for one, and what lies in the folder, or came as
// a zip file, is looked at as the person would find it.

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  exportFileUrl,
  type ExportOf,
  type ExportStatus,
  type Page,
  type PropertyType,
  type StoredValue,
} from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { runGit } from "../git/git-runner.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { file, idOf, picture, send } from "../testing/send-attachment.ts";
import { rawRequest, spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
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
  const started = await loom.client.export.start({ of, folder });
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
  ]);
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
      "> 🌱 Slowly\n",
    ].join("\n\n"),
  );
  // A Page that isn't in the export stays readable words.
  expect(text("Beds & paths/North bed (shade).md")).toBe(
    "# North bed (shade)\n\nUp: [**Garden**](../Garden.md), and Shed\n",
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
| [Übergabe](Books/Übergabe.md) | Le Guin, "Ursula" | -1,200.5 | Yes | 5 Jan 2027 |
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
- **Pages:** -1,200.5
- **Read:** Yes
- **Due:** 5 Jan 2027
- **Hidden:** a \\*note\\*
`,
  );
  expect(text("Books/Empty - one.md")).toBe("# Empty | one\n");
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
  const mast = { kind: "file", projectId, path: "src/mast.ts" } as const;
  await writtenPage(loom, { projectId }, "Sail", [
    lineOf(
      linkOf({ kind: "workspace", id: work.id }),
      styled(" and "),
      linkOf({ kind: "chat", id: chat.id }),
    ),
    lineOf(linkOf({ ...mast, lines: null })),
    lineOf(linkOf({ ...mast, lines: { from: 2, to: 3 } })),
    lineOf(linkOf({ kind: "chat", id: nobody })),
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
    "Deleted chat\n",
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
    const started = await client.export.start({ of: { kind: "everything" }, folder });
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
  const asked = await loom.client.export.start({ of, folder });
  expect(asked).toEqual({ began: false, folder: join(folder, "Attic"), free: "Attic 3" });
  expect(readdirSync(folder).toSorted()).toEqual(["Attic", "Attic 2"]);

  const again = await loom.client.export.start({ of, folder, anyName: true });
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
  const started = await loom.client.export.start({ of, folder });
  if (!started.began) throw new Error("There is nothing yet");
  const { id } = started.status;
  // It shows how far it is, under a name that says it isn't whole.
  for await (const { data } of await loom.client.export.status()) if (data!.size > 0) break;
  expect(readdirSync(folder)).toEqual(["Films (unfinished)"]);
  const small = await newProject("Small");
  await writtenPage(loom, { projectId: small }, "Small");
  const next = { of: { kind: "project", id: small } as const, folder };
  await expect(loom.client.export.start(next)).rejects.toMatchObject({ code: "CONFLICT" });

  const other = await connectClient(server);
  // The window that began it may be closed: it goes on, and any other can stop it.
  expect(await other.client.export.stop({ id })).toMatchObject({ state: "stopped", left: null });
  other.close();
  expect(await over(id)).toMatchObject({ state: "stopped", folder: null });
  expect(readdirSync(folder)).toEqual([]);
  expect((await exported(next.of, folder)).state).toBe("done");
});

test("a folder that can't be written to, or is Loom's own, is refused with why", async () => {
  const projectId = await newProject("Porch");
  const of = { kind: "project", id: projectId } as const;
  await expect(loom.client.export.start({ of, folder: newFolder() })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
  await writtenPage(loom, { projectId }, "Porch");
  const inLoom = join(server.dataDir, "attachments");
  for (const folder of [server.dataDir, inLoom, join(outside, "nowhere"), "relative"]) {
    await expect(loom.client.export.start({ of, folder })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  }
});

/** Fetches the zip file as a browser does. */
const fetchZip = (id: string, signal?: AbortSignal) =>
  fetch(`http://127.0.0.1:${server.port}${exportFileUrl(id)}`, {
    headers: { cookie: server.cookie },
    ...(signal ? { signal } : {}),
  });
async function began(of: ExportOf): Promise<string> {
  const started = await loom.client.export.start({ of });
  if (!started.began) throw new Error("A zip file has no folder in its way");
  return started.status.id;
}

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
  await loom.client.export.start({ of: await large("Reels"), folder });
  for await (const { data } of await loom.client.export.status()) if (data!.size > 0) break;
  expect(readdirSync(folder)).toEqual(["Reels (unfinished)"]);
  loom.close();
  await server.stop();
  expect(readdirSync(folder)).toEqual([]);
});
