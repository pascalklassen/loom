// Loom files over the wire: Pages go out as one and come in again, here or in another Loom,
// and what came in is looked at as a second export has it, which holds all there is.

import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  importRoute,
  attachmentUrl,
  exportFileUrl,
  rowsIn,
  type ArrivedFile,
  type ExportOf,
  type ExportStatus,
  type LoomTemplate,
  type Page,
  type PagesInto,
} from "@loom/contract";
import { loomTemplates } from "@loom/databases";
import { readPage, stepsBetween, type PageDoc } from "@loom/pages";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { zipOf } from "../export/zip.ts";
import { DatabaseWindow } from "../testing/database-window.ts";
import { databaseOf, rowIn } from "../testing/linked-databases.ts";
import { readZip } from "../testing/read-zip.ts";
import { picture, send } from "../testing/send-attachment.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { line, lineOf, linkTo, writtenPage, type Block } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";
import { manifestName, pageName, type FiledPage, type Manifest } from "./loom-file.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const exportedOn = new Date("2027-01-10T08:00:00");
const importedOn = new Date("2027-01-12T08:00:00");

/** A Loom of its own, with a window on it. */
interface Loom {
  server: SpawnedServer;
  ws: WsClient;
}
async function startLoom(clock: Date): Promise<Loom> {
  const server = await spawnServer([], { clock });
  return { server, ws: await connectClient(server) };
}

let here: Loom;
let other: Loom;
let outside: string;
beforeAll(async () => {
  outside = mkdtempSync(join(tmpdir(), "loom-file-"));
  [here, other] = await Promise.all([startLoom(exportedOn), startLoom(importedOn)]);
});
afterAll(async () => {
  for (const loom of [here, other]) {
    loom?.ws.close();
    await loom?.server.stop();
  }
  rmSync(outside, { recursive: true, force: true });
});

async function now<T>(stream: AsyncIterable<{ type: string; data: unknown }>): Promise<T> {
  for await (const event of stream) if (event.type === "snapshot") return event.data as T;
  throw new Error("The stream ended");
}
const pagesOf = async ({ ws }: Loom) => now<Page[]>(await ws.client.page.list());
const newProject = async ({ ws }: Loom, name: string) => (await ws.client.project.add({ name })).id;
const titlesIn = async (loom: Loom, projectId: string, parentId: string | null = null) =>
  (await pagesOf(loom))
    .filter((page) => page.projectId === projectId && page.parentId === parentId)
    .toSorted((a, b) => a.position - b.position)
    .map(({ title }) => title);
const textOf = async ({ ws }: Loom, pageId: string) =>
  readPage((await now<{ doc: PageDoc }>(await ws.client.page.subscribe({ pageId }))).doc)
    .textContent;

async function over({ ws }: Loom, id: string): Promise<ExportStatus> {
  for await (const { data } of await ws.client.export.status()) {
    if (data?.id === id && data.state !== "running") return data;
  }
  throw new Error("The stream ended");
}

/** A Loom file of it, as a browser fetches one. */
async function exported(loom: Loom, of: ExportOf): Promise<Buffer> {
  const started = await loom.ws.client.export.start({ of, as: "loom" });
  if (!started.began) throw new Error("It is there already");
  const { cookie, origin } = loom.server;
  const response = await fetch(`${origin}${exportFileUrl(started.status.id)}`, {
    headers: { cookie },
  });
  expect(response.headers.get("content-disposition")).toContain(".loom");
  const bytes = Buffer.from(await response.arrayBuffer());
  expect(await over(loom, started.status.id)).toMatchObject({ state: "done", why: null });
  return bytes;
}

const post = ({ server }: Loom, bytes: Uint8Array) =>
  fetch(`${server.origin}${importRoute}`, {
    method: "POST",
    headers: { cookie: server.cookie, origin: server.origin },
    body: new Uint8Array(bytes),
  });
async function arrived(loom: Loom, bytes: Uint8Array): Promise<ArrivedFile> {
  const response = await post(loom, bytes);
  if (!response.ok) throw new Error(await response.text());
  return (await response.json()) as ArrivedFile;
}
const imported = async (loom: Loom, bytes: Uint8Array, into: PagesInto) =>
  loom.ws.client.pageImport.run({ id: (await arrived(loom, bytes)).id, into });
const intoProject = (projectId: string): PagesInto => ({
  place: { projectId, workspaceId: null, parentId: null },
});

const jsonIn = <T>(files: Map<string, Buffer>, name: string) =>
  JSON.parse(files.get(name)!.toString()) as T;
/** What a file holds, as Loom reads it. */
function opened(bytes: Buffer): { about: Manifest; pages: FiledPage[]; files: string[] } {
  const files = readZip(bytes);
  const about = jsonIn<Manifest>(files, manifestName);
  return {
    about,
    pages: about.pages.map((id) => jsonIn<FiledPage>(files, pageName(id))),
    files: [...files.keys()],
  };
}

const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
/**
 * All a file holds, with what has an id counted instead, in an order that both files have: two
 * are the same when they say the same of the same things.
 */
function told(bytes: Buffer, { besides = [] }: { besides?: (keyof FiledPage["page"])[] } = {}) {
  const { about, pages } = opened(bytes);
  const counted = new Map<string, string>();
  const count = (text: string) => {
    for (const [id] of text.matchAll(uuid)) {
      if (!counted.has(id)) counted.set(id, `#${counted.size}`);
    }
  };
  const inOrder = (items: readonly { id: string }[] | undefined) =>
    items?.forEach(({ id }) => count(id));
  inOrder(about.projects);
  for (const id of about.pages) count(id);
  for (const { setup } of pages) {
    for (const property of setup?.properties ?? []) {
      count(property.id);
      inOrder(property.options);
    }
    inOrder(setup?.views);
  }
  // By what they say, as they have no order of their own.
  const parts = pages.flatMap((page) => page.parts.toSorted((a, b) => (a.at ?? 0) - (b.at ?? 0)));
  inOrder(parts);
  for (const { doc } of pages) count(JSON.stringify(doc));
  const plain = (value: unknown): unknown =>
    JSON.parse(JSON.stringify(value).replaceAll(uuid, (id) => counted.get(id) ?? id));
  const sorted = <T>(items: readonly T[]) =>
    (plain(items) as T[]).toSorted((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return {
    projects: plain(about.projects),
    attachments: about.attachments,
    pages: pages.map(({ parts: links, filled, ...page }) => ({
      ...(plain({
        ...page,
        page: Object.fromEntries(
          Object.entries(page.page).filter(([key]) => !(besides as string[]).includes(key)),
        ),
      }) as object),
      parts: sorted(links),
      filled: sorted(filled),
    })),
  };
}

async function write({ ws }: Loom, pageId: string, ...content: Block[]) {
  const { doc, version } = await now<{ doc: PageDoc; version: number }>(
    await ws.client.page.subscribe({ pageId }),
  );
  const steps = stepsBetween(readPage(doc), readPage({ type: "doc", content }));
  const { accepted } = await ws.client.page.write({
    pageId,
    client: "test",
    version,
    steps: steps.map((step) => step.toJSON() as { stepType: string }),
  });
  expect(accepted).toBe(true);
}

const synced = (id: string, says: string): Block => ({
  type: "synced",
  attrs: { id },
  content: [line(says)],
});

/** A Project with one of everything that Loom keeps of a Page. */
async function house() {
  const { ws, server } = here;
  const { client } = ws;
  const projectId = await newProject(here, "House");
  await client.project.update({ id: projectId, instructions: "Count in euros." });
  const place = { projectId, workspaceId: null };
  const photo = await send(server, ws, "a photo");
  const cover = await send(server, ws, "a cover");

  const people = await databaseOf(ws, projectId, "People", [{ name: "Phone", type: "text" }]);
  const jobs = await databaseOf(ws, projectId, "Jobs", [
    { name: "Due", type: "date" },
    { name: "Hours", type: "number" },
    { name: "Status", type: "status" },
    { name: "Kind", type: "choice" },
    { name: "Room", type: "tags" },
    { name: "Who", type: "pages", linksTo: people.id },
    { name: "Number", type: "id" },
    { name: "Papers", type: "files" },
    { name: "Gone", type: "text" },
    { name: "Made", type: "created" },
  ]);
  const ids = jobs.ids;
  const databaseId = jobs.id;
  const change = (name: string, settings: object) =>
    client.database.changeProperty({ databaseId, propertyId: ids[name]!, ...settings });
  await change("Number", { prefix: "JOB" });
  await change("Hours", { decimals: 1, bar: 10 });
  await change("Due", { remind: [{ before: 1, at: "09:00" }] });
  const optionOf = async (name: string, option: string) =>
    (await client.database.addOption({ databaseId, propertyId: ids[name]!, name: option })).option
      .id;
  const repair = await optionOf("Kind", "Repair");
  const paint = await optionOf("Kind", "Paint");
  const kitchen = await optionOf("Room", "Kitchen");
  const bath = await optionOf("Room", "Bath");
  await client.database.changeOption({
    databaseId,
    propertyId: ids["Kind"]!,
    optionId: paint,
    colour: "teal",
  });
  const status = (await DatabaseWindow.open(ws, databaseId)).setup!.properties.find(
    ({ name }) => name === "Status",
  )!;
  const done = status.options!.find(({ part }) => part === "done")!.id;
  const { property: cost } = await client.database.addProperty({
    databaseId,
    name: "Cost",
    type: "formula",
    formula: `{property:${ids["Hours"]}}*40`,
  });
  await client.database.changeProperty({ databaseId, propertyId: cost.id, look: "euro" });
  await client.database.addProperty({
    databaseId,
    name: "Finish",
    type: "button",
    sets: [
      { property: ids["Status"]!, to: done },
      { property: ids["Due"]!, to: { today: true, plus: 2 } },
    ],
  });
  await client.database.addProperty({
    databaseId: people.id,
    name: "Their jobs",
    type: "pages",
    mirrors: ids["Who"]!,
  });
  await client.database.renameTitle({ databaseId, name: "Job" });

  const ada = await rowIn(ws, projectId, people, "Ada", { Phone: "0123" });
  const fence = await rowIn(ws, projectId, jobs, "Mend the fence", {
    Due: "2027-03-01",
    Hours: 2.5,
    Status: done,
    Kind: paint,
    Room: [bath, kitchen],
    Who: [ada.id],
    Gone: "Not this",
  });
  const last = await rowIn(ws, projectId, jobs, "One too many");
  const sink = await rowIn(ws, projectId, jobs, "Fix the sink", {
    Kind: repair,
    Hours: 1,
  });
  const latest = await rowIn(ws, projectId, jobs, "The latest");
  await write(here, fence.id, line("Buy wood first"));
  // The numbers of those that are gone are not given again.
  for (const { id } of [last, latest]) await client.page.remove({ pageId: id });
  await client.database.removeProperty({ databaseId, propertyId: ids["Gone"]! });

  const { view } = await client.database.addView({ databaseId, name: "Board", layout: "board" });
  const filters = [
    { property: ids["Kind"]!, test: "is", value: paint },
    { property: ids["Who"]!, test: "filled" },
  ] as const;
  await client.database.changeView({
    databaseId,
    viewId: view.id,
    filters: [...filters],
    sorts: [{ property: ids["Due"]!, down: true }],
  });

  const template = await client.page.create({
    ...place,
    parentId: databaseId,
    title: "Water the plants",
    template: true,
  });
  await write(here, template.id, line("All of them"));
  await client.page.setIcon({ pageId: template.id, icon: "💧" });
  await client.database.setValues({
    rows: [{ page: template.id, values: { [ids["Hours"]!]: 1 } }],
  });
  await client.database.setRepeat({
    databaseId,
    template: template.id,
    repeat: {
      every: 1,
      unit: "month",
      monthday: 1,
      from: "2027-01-01",
      date: ids["Due"]!,
      ahead: 60,
    },
  });
  await vi.waitFor(async () =>
    expect(rowsIn(await pagesOf(here), { id: databaseId })).toHaveLength(4),
  );

  const plan = await writtenPage(ws, { projectId }, "Plan");
  const beds = await writtenPage(ws, { projectId, parentId: plan.id }, "Beds", ["Beans", "Peas"]);
  const shared = crypto.randomUUID();
  await write(here, beds.id, line("Beans"), line("Peas"), synced(shared, "Water twice"));
  const { part } = await client.page.namePart({
    pageId: beds.id,
    place: { at: 7, words: "Peas" },
  });
  await write(
    here,
    plan.id,
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "This year" }] },
    lineOf(linkTo(beds.id), { type: "pageLink", attrs: { id: beds.id, part } }, linkTo(fence.id)),
    picture(photo, "shed.png", "The shed"),
    { type: "view", attrs: { database: databaseId, view: view.id } },
    synced(shared, "Water twice"),
  );
  await client.page.setIcon({ pageId: plan.id, icon: ":trees/green:" });
  await client.page.setWide({ pageId: plan.id, wide: true });
  await client.page.setStyle({
    pageId: plan.id,
    change: {
      part: "cover",
      to: { of: { type: "picture", id: cover, name: "sky.jpg" }, height: "high", at: 20 },
    },
  });
  await client.page.setStyle({
    pageId: plan.id,
    change: { part: "colour", to: { main: "#3d7ea6", tint: "soft" } },
  });
  await client.page.setLocked({ pageId: plan.id, locked: true });

  const daily = await client.dailyNotes.keepIn({ projectId });
  const today = await client.dailyNotes.openToday();
  await write(here, today!.id, line("Rain"));
  filledIn(sink, ids["Kind"]!, repair);
  return { projectId, plan, beds, databaseId, people, ids, fence, sink, ada, daily, photo };
}

/** Has the Kind of a row be Claude's, as it is once Claude filled it in. */
function filledIn(row: Page, property: string, value: string) {
  const db = new DatabaseSync(join(here.server.dataDir, "loom.db"));
  db.prepare("INSERT INTO filled_values VALUES (?, ?, ?, ?)").run(
    row.id,
    property,
    JSON.stringify(value),
    "what it read",
  );
  db.close();
}

const number = (window: DatabaseWindow, row: Page) => window.holds(row)["Number"];

let made: Awaited<ReturnType<typeof house>>;
let wholeFile: Buffer;
beforeAll(async () => {
  made = await house();
  wholeFile = await exported(here, { kind: "project", id: made.projectId });
});

test("a Project comes into another Loom exactly as it was", async () => {
  const about = await arrived(other, wholeFile);
  expect(about).toMatchObject({ name: "House", projects: ["House"], missing: 0, elsewhere: [] });
  expect(about.pages).toBe(opened(wholeFile).pages.length);
  const { client } = other.ws;
  const result = await client.pageImport.run({ id: about.id, into: { projects: "new" } });
  expect(result.left).toEqual([]);
  const [projectId] = result.projects;
  expect(await titlesIn(other, projectId!)).toEqual(await titlesIn(here, made.projectId));
  const again = await exported(other, { kind: "project", id: projectId! });
  expect(told(again)).toEqual(told(wholeFile));
  // None of the ids is one of the file's.
  const ours = new Set(opened(again).about.pages);
  expect(opened(wholeFile).about.pages.filter((id) => ours.has(id))).toEqual([]);

  // What a row's Formula gives, and the number of the next one, go on from there.
  const jobs = (await pagesOf(other)).find(({ title }) => title === "Jobs")!;
  const before = opened(wholeFile).pages.find(({ page }) => page.title === "Jobs")!;
  const next = await client.page.create({
    projectId: projectId!,
    workspaceId: null,
    parentId: jobs.id,
    title: "Next",
  });
  const window = await DatabaseWindow.open(other.ws, jobs.id);
  expect(number(window, next)).toBe(Object.values(before.lastIds)[0]! + 1);
  // The daily notes go on in what came, as nothing kept them there.
  const daily = await now<{ databaseId: string }>(await client.dailyNotes.get());
  expect((await pagesOf(other)).find(({ id }) => id === daily.databaseId)!.projectId).toBe(
    projectId,
  );
  // A picture is there to be seen.
  const shown = await fetch(`${other.server.origin}${attachmentUrl(made.photo, "shed.png")}`, {
    headers: { cookie: other.server.cookie },
  });
  expect(await shown.text()).toBe("a photo");
});

test("a Page comes back beside the one it was made from, and shares nothing with it", async () => {
  const file = await exported(here, { kind: "page", id: made.databaseId });
  const into = await newProject(here, "Barn");
  await writtenPage(here.ws, { projectId: into }, "Was here");
  const { pages, left } = await imported(here, file, intoProject(into));
  expect(left).toEqual([]);
  expect(await titlesIn(here, into)).toEqual(["Jobs", "Was here"]);
  const again = await exported(here, { kind: "page", id: pages[0]! });
  const options = { besides: ["position" as const, "projectId" as const] };
  const [one, two] = [told(file, options), told(again, options)];
  expect(two.pages.slice(1)).toEqual(one.pages.slice(1));
  const rows = rowsIn(await pagesOf(here), { id: pages[0]! });
  const fence = rows.find(({ title }) => title === "Mend the fence")!;
  await write(here, fence.id, line("Another text"));
  expect(await textOf(here, made.fence.id)).toBe("Buy wood first");
});

test("daily notes that come in don't take the place of those that are here", async () => {
  const kept = async () => now(await here.ws.client.dailyNotes.get());
  const before = await kept();
  await imported(here, wholeFile, { projects: "new" });
  expect(await kept()).toEqual(before);
});

test("what was deleted for good is whole again, and Undo takes it away", async () => {
  const projectId = await newProject(here, "Attic");
  const box = await writtenPage(here.ws, { projectId }, "Box", ["Letters"]);
  await writtenPage(here.ws, { projectId, parentId: box.id }, "Letters", ["Dear Ada"]);
  const file = await exported(here, { kind: "page", id: box.id });
  await here.ws.client.page.remove({ pageId: box.id });
  const { pages, changes } = await imported(here, file, intoProject(projectId));
  expect(await titlesIn(here, projectId)).toEqual(["Box"]);
  expect(await titlesIn(here, projectId, pages[0]!)).toEqual(["Letters"]);
  expect(await textOf(here, pages[0]!)).toBe("Letters");
  await here.ws.client.database.takeBack({ changes, withPages: true });
  expect(await titlesIn(here, projectId)).toEqual([]);
});

test("rows that go into another Database keep what it has a place for", async () => {
  const projectId = await newProject(here, "Garage");
  const cars = await databaseOf(here.ws, projectId, "Cars", [
    { name: "Due", type: "date" },
    { name: "Price", type: "number" },
  ]);
  const car = await rowIn(here.ws, projectId, cars, "Van", {
    Due: "2027-05-01",
    Price: 900,
  });
  const boats = await databaseOf(here.ws, projectId, "Boats", [{ name: "Due", type: "date" }]);
  const file = await exported(here, { kind: "page", id: car.id });
  const into = (parentId: string): PagesInto => ({
    place: { projectId, workspaceId: null, parentId },
  });
  const there = await imported(here, file, into(boats.id));
  expect(there.left).toEqual(["Price"]);
  const window = await DatabaseWindow.open(here.ws, boats.id);
  expect(window.holds({ id: there.pages[0]! })).toEqual({ Due: "2027-05-01" });
  const back = await imported(here, file, into(cars.id));
  expect(back.left).toEqual([]);
  const own = await DatabaseWindow.open(here.ws, cars.id);
  expect(own.values(back.pages[0]!)).toEqual(own.values(car.id));
});

test("Claude fills in nothing of what was empty", async () => {
  const projectId = await newProject(here, "Shop");
  const wares = await databaseOf(here.ws, projectId, "Wares", [{ name: "Aisle", type: "text" }]);
  await rowIn(here.ws, projectId, wares, "Flour");
  await here.ws.client.database.changeProperty({
    databaseId: wares.id,
    propertyId: wares.ids["Aisle"]!,
    fill: { ask: "Where it stands" },
  });
  const file = await exported(here, { kind: "page", id: wares.id });
  await imported(here, file, intoProject(projectId));
  const db = new DatabaseSync(join(here.server.dataDir, "loom.db"));
  expect(db.prepare("SELECT page_id FROM rows_to_fill").all()).toEqual([]);
  db.close();
});

/** All of it but the Project, which is another one. */
const without = (bytes: Buffer) => ({
  ...told(bytes, { besides: ["projectId"] }),
  projects: [],
});

test.each(Object.keys(loomTemplates) as LoomTemplate[])(
  "Loom's own Template “%s” comes back as it was",
  async (template) => {
    const projectId = await newProject(here, `With ${template}`);
    const place = { projectId, workspaceId: null, parentId: null };
    await here.ws.client.page.create({ ...place, title: "", database: template });
    const file = await exported(here, { kind: "project", id: projectId });
    const { projects } = await imported(here, file, { projects: "new" });
    const again = without(await exported(here, { kind: "project", id: projects[0]! }));
    expect(again).toEqual(without(file));
  },
);

test("it says which Pages are missing that those in it lead to", async () => {
  const projectId = await newProject(here, "Cellar");
  const wine = await writtenPage(here.ws, { projectId }, "Wine");
  const list = await writtenPage(here.ws, { projectId }, "List", [lineOf(linkTo(wine.id))]);
  const file = await exported(here, { kind: "page", id: list.id });
  // The one here still leads there.
  expect((await arrived(here, file)).elsewhere).toEqual([]);
  expect((await arrived(other, file)).elsewhere).toEqual(["Wine"]);
});

test("a Database without the one its rows link to works as far as it can", async () => {
  const projectId = await newProject(other, "Alone");
  const file = await exported(here, { kind: "page", id: made.databaseId });
  const about = await arrived(other, file);
  expect(about.elsewhere.toSorted()).toEqual(["Ada", "People"]);
  const { pages } = await other.ws.client.pageImport.run({
    id: about.id,
    into: intoProject(projectId),
  });
  const window = await DatabaseWindow.open(other.ws, pages[0]!);
  const fence = rowsIn(await pagesOf(other), { id: pages[0]! }).find(
    ({ title }) => title === "Mend the fence",
  )!;
  expect(window.holds(fence)).toMatchObject({ Hours: 2.5, Who: [made.ada.id] });
});

test("into a folder it is one file, which takes another name only when asked to", async () => {
  const { client } = here.ws;
  const of = { kind: "page", id: made.plan.id } as const;
  const start = (anyName?: true) =>
    client.export.start({ of, as: "loom", folder: outside, ...(anyName ? { anyName } : {}) });
  const first = await start();
  if (!first.began) throw new Error("There is nothing yet");
  expect(await over(here, first.status.id)).toMatchObject({
    state: "done",
    folder: join(outside, "Plan.loom"),
  });
  expect(await start()).toEqual({
    began: false,
    folder: join(outside, "Plan.loom"),
    free: "Plan 2.loom",
  });
  const second = await start(true);
  if (!second.began) throw new Error("It may take any name");
  await over(here, second.status.id);
  expect(readdirSync(outside).toSorted()).toEqual(["Plan 2.loom", "Plan.loom"]);
  const about = await arrived(other, readFileSync(join(outside, "Plan.loom")));
  expect(about).toMatchObject({ name: "Plan", pages: 2 });
  expect(about.elsewhere.toSorted()).toEqual(["Jobs", "Mend the fence"]);
});

/** The file with something in it changed. */
async function changed(bytes: Buffer, by: (files: Map<string, string | Buffer>) => void) {
  const files = new Map<string, string | Buffer>(readZip(bytes));
  by(files);
  const all = (async function* () {
    for (const [path, content] of files) {
      const bytesOf = Buffer.from(content);
      yield {
        path,
        content: {
          read: async function* () {
            yield bytesOf;
          },
        },
      };
    }
  })();
  const parts: Uint8Array[] = [];
  for await (const part of zipOf(all, exportedOn)) parts.push(part);
  return Buffer.concat(parts);
}
const twice = ({ pages }: Manifest) => ({ pages: [...pages, pages[0]!] });
const insideOut = ({ pages }: Manifest) => ({ pages: pages.toReversed() });
const withAbout = (bytes: Buffer, change: (about: Manifest) => object) =>
  changed(bytes, (files) => {
    const about = JSON.parse(files.get(manifestName)!.toString()) as Manifest;
    files.set(manifestName, JSON.stringify({ ...about, ...change(about) }));
  });

test("a file that can't be imported is refused before anything is made of it", async () => {
  const before = (await pagesOf(here)).length;
  const refusal = async (bytes: Uint8Array) => {
    const response = await post(here, bytes);
    expect(response.status).toBe(400);
    return response.text();
  };
  const noLoomFile = await refusal(Buffer.from("Title,Due\nFence,2027-03-01\n"));
  expect(noLoomFile).toMatchInlineSnapshot(
    `"This is no Loom file. Loom imports Pages from a .loom file, which an export makes when you pick “To import into Loom”."`,
  );
  expect(await refusal(new Uint8Array())).toBe(noLoomFile);
  // A zip file of something else, the export as Markdown among them.
  expect(await refusal(await changed(wholeFile, (files) => files.delete(manifestName)))).toBe(
    noLoomFile,
  );

  const newer = await refusal(await withAbout(wholeFile, () => ({ needs: "9999-tomorrow" })));
  expect(newer).toMatchInlineSnapshot(
    `"This file is from a newer Loom. Update this one, then import it."`,
  );
  expect(await refusal(await withAbout(wholeFile, ({ format }) => ({ format: format + 1 })))).toBe(
    newer,
  );

  const damaged = await refusal(await withAbout(wholeFile, () => ({ pages: [] })));
  expect(damaged).toMatchInlineSnapshot(
    `"This file is damaged, or a part of it is missing. Export it again."`,
  );
  for (const change of [twice, insideOut]) {
    expect(await refusal(await withAbout(wholeFile, change))).toBe(damaged);
  }
  const flipped = Buffer.from(wholeFile);
  const at = flipped.indexOf("pages/") + 60;
  flipped[at] = flipped[at]! ^ 0xff;
  expect(await refusal(flipped)).toBe(damaged);
  // One that was cut off has no end that tells what it is.
  expect(await refusal(wholeFile.subarray(0, wholeFile.length - 100))).toBe(noLoomFile);
  expect((await pagesOf(here)).length).toBe(before);
});

test("a picture that isn't what it says it is stops all of it", async () => {
  const bytes = await changed(wholeFile, (files) => {
    files.set(`attachments/${made.photo}`, "a phoTo");
  });
  const loom = await startLoom(importedOn);
  try {
    await expect(imported(loom, bytes, { projects: "new" })).rejects.toThrow("damaged");
    expect(await pagesOf(loom)).toEqual([]);
  } finally {
    loom.ws.close();
    await loom.server.stop();
  }
});

test("a file is imported once, and one that was let go not at all", async () => {
  const projectId = await newProject(here, "Loft");
  const file = await exported(here, { kind: "page", id: made.beds.id });
  const { client } = here.ws;
  const one = await arrived(here, file);
  await client.pageImport.run({ id: one.id, into: intoProject(projectId) });
  const again = client.pageImport.run({ id: one.id, into: intoProject(projectId) });
  await expect(again).rejects.toMatchObject({ code: "NOT_FOUND" });
  const two = await arrived(here, file);
  await client.pageImport.letGo({ id: two.id });
  const gone = client.pageImport.run({ id: two.id, into: intoProject(projectId) });
  await expect(gone).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(readdirSync(join(here.server.dataDir, "imports"))).toHaveLength(1);
  expect(await titlesIn(here, projectId)).toEqual(["Beds"]);
});
