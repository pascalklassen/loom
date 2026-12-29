// The format of the Pages kept: one in an older format is brought up to this
// build's as the server starts, once, with its history. And the Versions of a
// Session's turn and of Loom itself, which nothing makes over the wire yet.

import { randomUUID } from "node:crypto";
import { deflateRawSync } from "node:zlib";
import { newSetup } from "@loom/databases";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { PageContent } from "@loom/contract";
import { emptyPage, readPage, type PageDoc, type PageMigration } from "@loom/pages";
import { Step } from "@tiptap/pm/transform";
import { openStores, type Stores } from "../db/stores.ts";
import { Projects } from "../projects/projects.ts";
import { Restoring } from "./restoring.ts";
import { Pages } from "./pages.ts";

let dataDir: string;
let stores: Stores;
beforeEach(() => {
  now = 1000;
  dataDir = mkdtempSync(join(tmpdir(), "loom-pages-"));
  stores = openStores(dataDir);
});
afterEach(() => {
  stores.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const here = { by: { kind: "person" }, client: "here" } as const;

let now = 1000;
const minute = 60_000;

/** The Pages as a server that knows these migrations starts with them. */
const startedWith = (migrations: readonly PageMigration[]) =>
  new Pages({
    db: stores.db,
    hasProject: () => true,
    workspace: () => undefined,
    now: () => now,
    migrations,
  });

const kept = async (pages: Pages, pageId: string) => {
  const abort = new AbortController();
  for await (const event of pages.follow(pageId, undefined, abort.signal)) {
    abort.abort();
    if (event.type === "snapshot") return event.data;
  }
  throw new Error("The Page has no text");
};

// Say format 2 has a heading on top of every text, and 3 has the lines the other way round.
const addHeading: PageMigration = (doc) => ({
  ...doc,
  content: [
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Top" }] },
    ...(doc.content ?? []),
  ],
});
const turnRound: PageMigration = (doc) => ({
  ...doc,
  content: (doc.content ?? []).toReversed(),
});

test("a Page in an older format is migrated once, and an open copy of it is taken anew", async () => {
  const { id: projectId } = await new Projects(stores.db).add({ name: "Garden" });
  const before = startedWith([]);
  const page = before.create({ projectId, workspaceId: null, parentId: null }, here);
  const typed = {
    stepType: "replace",
    from: 1,
    to: 1,
    slice: { content: [{ type: "text", text: "Beans" }] },
  };
  before.write({ pageId: page.id, version: 0, steps: [typed] }, here);
  expect(await kept(before, page.id)).toMatchObject({ format: 1, version: 1 });

  const migrated = {
    format: 3,
    version: 2,
    doc: {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Beans" }] },
        { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Top" }] },
      ],
    },
  };
  const after = startedWith([addHeading, turnRound]);
  expect(await kept(after, page.id)).toMatchObject(migrated);
  expect(after.changesSince(page.id, 1)).toBeNull();
  expect(after.write({ pageId: page.id, version: 2, steps: [typed] }, here)).toEqual({
    accepted: true,
  });

  // Started again, nothing is left to migrate.
  const again = startedWith([addHeading, turnRound]);
  expect(await kept(again, page.id)).toMatchObject({ format: 3, version: 3 });
});

test("a Page a newer Loom wrote is shown to nobody as something else, and takes no changes", async () => {
  const { id: projectId } = await new Projects(stores.db).add({ name: "Garden" });
  const page = startedWith([(doc) => doc]).create(
    { projectId, workspaceId: null, parentId: null },
    here,
  );
  const older = startedWith([]);
  expect(await kept(older, page.id)).toMatchObject({ format: 2 });
  expect(() => older.retitle(page.id, "Beds", here)).toThrow("A newer Loom wrote this Page");
});

const insert = (at: number, text: string) => ({
  stepType: "replace",
  from: at,
  to: at,
  slice: { content: [{ type: "text", text }] },
});
const newLine = (at: number) => ({
  stepType: "replace",
  from: at,
  to: at,
  slice: { content: [{ type: "paragraph" }, { type: "paragraph" }], openStart: 1, openEnd: 1 },
});
const textOf = ({ title, doc }: PageContent) => {
  const node = readPage(doc);
  return [title, node.textBetween(0, node.content.size, "/")].join(": ");
};

/** What each Version says, the oldest first, and the same worked out from its single changes. */
function saidAndReplayed(pages: Pages, pageId: string) {
  const versions = pages.versions(pageId).toReversed();
  return {
    said: versions.map(({ id }) => textOf(pages.version(pageId, id).content)),
    replayed: versions.map(({ id }) => {
      const single = pages.changesOf(pageId, id);
      if (!single) return null;
      let { title } = single.before;
      let doc = readPage(single.before.doc);
      for (const { edit } of single.changes) {
        if (edit.type === "title") title = edit.title;
        if (edit.type !== "steps") continue;
        for (const step of edit.steps) doc = Step.fromJSON(doc.type.schema, step).apply(doc).doc!;
      }
      return textOf({ title, doc: doc.toJSON() as PageDoc });
    }),
  };
}

test("a new format carries the history along: every Version and every single change", async () => {
  const { id: projectId } = await new Projects(stores.db).add({ name: "Garden" });
  const before = startedWith([]);
  const { id: pageId } = before.create({ projectId, workspaceId: null, parentId: null }, here);
  before.retitle(pageId, "Beds", here);
  before.write({ pageId, version: 0, steps: [insert(1, "B"), insert(2, "eans")] }, here);
  before.write({ pageId, version: 2, steps: [newLine(6)] }, here);
  now += 60 * minute;
  before.write({ pageId, version: 3, steps: [insert(8, "Peas"), insert(1, "Two ")] }, here);
  now += 60 * minute;
  before.retitle(pageId, "Beds 2027", here);

  const says = ["Beds: Beans/", "Beds: Two Beans/Peas", "Beds 2027: Two Beans/Peas"];
  expect(saidAndReplayed(before, pageId)).toEqual({ said: says, replayed: says });
  const [, second] = before.versions(pageId).toReversed();
  const who = before.changesOf(pageId, second!.id)!.changes.map(({ at, by }) => ({ at, by }));

  // Two updates, one after the other, and the Page changes between them.
  const headed = startedWith([addHeading]);
  const withHeading = [
    "Beds: Top/Beans/",
    "Beds: Top/Two Beans/Peas",
    "Beds 2027: Top/Two Beans/Peas",
  ];
  expect(saidAndReplayed(headed, pageId)).toEqual({ said: withHeading, replayed: withHeading });
  now += 60 * minute;
  const { version } = await kept(headed, pageId);
  headed.write({ pageId, version, steps: [insert(6, "Corn, ")] }, here);

  const turned = startedWith([addHeading, turnRound]);
  const after = [
    "Beds: /Beans/Top",
    "Beds: Peas/Two Beans/Top",
    "Beds 2027: Peas/Two Beans/Top",
    "Beds 2027: Peas/Corn, Two Beans/Top",
  ];
  expect(saidAndReplayed(turned, pageId)).toEqual({ said: after, replayed: after });
  expect(turned.changesOf(pageId, second!.id)!.changes.map(({ at, by }) => ({ at, by }))).toEqual(
    who,
  );

  // Going back to one from two formats ago.
  new Restoring({ db: stores.db, pages: turned, today: () => "2026-10-01" }).restore(
    { pageId, versionId: second!.id },
    here,
  );
  expect(textOf(await kept(turned, pageId))).toBe("Beds: Peas/Two Beans/Top");
});

test("a Session's turn is one Version, and each thing Loom does is one, with its reason", async () => {
  const { id: projectId } = await new Projects(stores.db).add({ name: "Garden" });
  const pages = startedWith([]);
  const { id: pageId } = pages.create({ projectId, workspaceId: null, parentId: null }, here);
  const claude = { by: { kind: "session", sessionId: "s1" }, client: null } as const;
  const loom = { by: { kind: "loom" }, client: null } as const;
  let version = 0;
  const type = (words: string, by: Parameters<Pages["write"]>[1]) =>
    pages.write({ pageId, version: version++, steps: [insert(1, words)] }, by);

  type("One", { ...claude, turn: "t1" });
  now += 45 * minute;
  pages.retitle(pageId, "Counting", { ...claude, turn: "t1" });
  type("Two", { ...claude, turn: "t2" });
  pages.retitle(pageId, "Done", { ...loom, reason: { type: "did", what: "Moved to Done" } });
  pages.retitle(pageId, "Doing", { ...loom, reason: { type: "did", what: "Moved to Doing" } });
  type("Three", here);

  expect(
    pages
      .versions(pageId)
      .toReversed()
      .map(({ id, by, reason }) => [
        by.kind,
        reason?.type === "did" ? reason.what : null,
        textOf(pages.version(pageId, id).content),
      ]),
  ).toEqual([
    ["person", null, ": "],
    ["session", null, "Counting: One"],
    ["session", null, "Counting: TwoOne"],
    ["loom", "Moved to Done", "Done: TwoOne"],
    ["loom", "Moved to Doing", "Doing: TwoOne"],
    ["person", null, "Doing: ThreeTwoOne"],
  ]);
});

test("a Database's Version from before Views had all their settings opens, and goes back", async () => {
  const { id: projectId } = await new Projects(stores.db).add({ name: "Garden" });
  const pages = startedWith([]);
  const place = { projectId, workspaceId: null, parentId: null };
  const setup = newSetup([{ name: "Price", type: "number" }], randomUUID);
  const { id: pageId } = pages.create({ ...place, setup }, here);
  const [view] = setup.views;
  now += 60 * minute;
  pages.together(here, (together) => {
    const sorts = [{ property: setup.properties[0]!.id, down: true }];
    const { id } = view!;
    together.setUp(pageId, { type: "setup", of: "view", id, field: "sorts", to: sorts });
  });
  const [, old] = pages.versions(pageId);
  // As the build that made Databases kept it.
  const { name, position, shown } = view!;
  const early = {
    title: "",
    doc: emptyPage(),
    setup: { ...setup, views: [{ id: view!.id, name, position, shown, layout: "table" }] },
  };
  stores.db.write((tx) =>
    tx.run(
      "UPDATE page_versions SET content = ? WHERE id = ?",
      deflateRawSync(JSON.stringify(early)),
      old!.id,
    ),
  );
  expect(pages.version(pageId, old!.id).content.setup).toEqual(setup);
  expect(pages.versions(pageId).map(({ did }) => did)).toEqual([
    ["Changed the sorting of “Table”"],
    [],
  ]);
  new Restoring({ db: stores.db, pages, today: () => "2026-10-01" }).restore(
    { pageId, versionId: old!.id },
    here,
  );
  const [restored] = pages.versions(pageId);
  expect(pages.version(pageId, restored!.id).content.setup).toEqual(setup);
});

test("a row's value that Loom changes is in a Version of Loom's, with its reason", async () => {
  const { id: projectId } = await new Projects(stores.db).add({ name: "Garden" });
  const pages = startedWith([]);
  const setup = newSetup([{ name: "State", type: "status" }], randomUUID);
  const place = { projectId, workspaceId: null, parentId: null };
  const database = pages.create({ ...place, setup }, here);
  const row = pages.create({ ...place, parentId: database.id }, here);
  const [state] = setup.properties;
  const [todo, doing] = state!.options!;
  const what = "Moved to In progress";
  pages.together({ by: { kind: "loom" }, client: null, reason: { type: "did", what } }, (all) =>
    all.setValue(row.id, state!.id, doing!.id),
  );
  const [version] = pages.versions(row.id);
  expect(version).toMatchObject({ by: { kind: "loom" }, reason: { type: "did", what } });
  expect(pages.version(row.id, version!.id)).toMatchObject({
    content: { values: { [state!.id]: doing!.id } },
    before: { values: { [state!.id]: todo!.id } },
    properties: [{ name: "State" }],
    propertiesBefore: [{ name: "State" }],
  });
});

test("whoever hears of a change can't break it, nor keep the others from hearing of it", async () => {
  const { id: projectId } = await new Projects(stores.db).add({ name: "Garden" });
  const pages = startedWith([]);
  const heard: string[] = [];
  const fault = new Error("It broke");
  const said = vi.spyOn(console, "error").mockImplementation(() => {});
  pages.onChanged(() => {
    throw fault;
  });
  pages.onChanged((changed) => heard.push(...changed.map(({ page }) => page.id)));
  const page = pages.create({ projectId, workspaceId: null, parentId: null }, here);
  expect(heard).toEqual([page.id]);
  expect(said).toHaveBeenCalledWith("[pages] telling of a change:", fault);
  said.mockRestore();
});
