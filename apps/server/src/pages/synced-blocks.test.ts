// A synced block says the same in every Page that has it
// (docs/adr/0021-a-synced-block-stands-in-full-in-every-page.md).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readPage, stepsBetween } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import { afterEach, beforeEach, expect, test } from "vitest";
import { openStores, type Stores } from "../db/stores.ts";
import { Projects } from "../projects/projects.ts";
import { Trash } from "../trash/trash.ts";
import { Pages, type ChangedBy } from "./pages.ts";
import { Restoring } from "./restoring.ts";

let dataDir: string;
let stores: Stores;
let pages: Pages;
let projects: Projects;
let projectId: string;
let now = 0;
beforeEach(async () => {
  now = Date.UTC(2027, 0, 1);
  dataDir = mkdtempSync(join(tmpdir(), "loom-synced-"));
  stores = openStores(dataDir);
  projects = new Projects(stores.db);
  projectId = (await projects.add({ name: "Garden" })).id;
  pages = new Pages({
    db: stores.db,
    hasProject: () => true,
    workspace: () => undefined,
    now: () => now,
  });
});
afterEach(() => {
  stores.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const person: ChangedBy = { by: { kind: "person" }, client: null };
const [one, two] = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];

type Block = { type: string; [more: string]: unknown };
const line = (words: string): Block => ({
  type: "paragraph",
  ...(words ? { content: [{ type: "text", text: words }] } : {}),
});
const synced = (id: string, ...lines: string[]): Block => ({
  type: "synced",
  attrs: { id },
  content: lines.map(line),
});
const text = (...blocks: (string | Block)[]): Node =>
  readPage({
    type: "doc",
    content: blocks.map((each) => (typeof each === "string" ? line(each) : each)),
  });

const page = (...blocks: (string | Block)[]): string =>
  pages.create(
    { projectId, workspaceId: null, parentId: null, title: "Plan", doc: text(...blocks) },
    person,
  ).id;
/** What each block says, those of a synced one in brackets. */
const says = (id: string): string[] =>
  pages
    .read(id)
    .children.map((block) =>
      block.type.name === "synced"
        ? `[${block.children.map((each) => each.textContent).join("|")}]`
        : block.textContent,
    );
const rewrite = (id: string, by: ChangedBy, ...blocks: (string | Block)[]) =>
  pages.together(by, (all) => {
    all.write(id, stepsBetween(pages.read(id), text(...blocks)));
    return all.changes();
  });

test("what is written in one Page stands in the others, and what is around it doesn't", () => {
  const plan = page("Over", synced(one, "Beans"), "Under");
  const list = page(synced(one, "Beans"), "Other");
  expect(pages.withSyncedBlock(one)).toEqual(expect.arrayContaining([plan, list]));
  const changes = rewrite(plan, person, "Above", synced(one, "Beans", "Peas"), "Under");
  expect(says(plan)).toEqual(["Above", "[Beans|Peas]", "Under"]);
  expect(says(list)).toEqual(["[Beans|Peas]", "Other"]);
  // It is one act, in the Page it was written in.
  expect(changes).toHaveLength(1);
  rewrite(list, person, synced(one, "Peas"), "Other");
  expect(says(plan)).toEqual(["Above", "[Peas]", "Under"]);
});

test("one that comes into a Page says what it says elsewhere by now", () => {
  const plan = page(synced(one, "Beans"));
  const made = page("New", synced(one, "An old copy"));
  expect(says(made)).toEqual(["New", "[Beans]"]);
  const other = page("Other");
  rewrite(other, person, "Other", synced(one, ""));
  expect(says(other)).toEqual(["Other", "[Beans]"]);
  expect(says(plan)).toEqual(["[Beans]"]);
});

test("one that leaves a Page stays in the others, and is no longer changed with them", () => {
  const plan = page(synced(one, "Beans"));
  const list = page(synced(one, "Beans"));
  rewrite(plan, person, "Beans");
  rewrite(list, person, synced(one, "Peas"));
  expect(says(plan)).toEqual(["Beans"]);
  expect(pages.withSyncedBlock(one)).toEqual([list]);
});

test("Undo of an agent's turn takes back what it wrote, in every Page", () => {
  const plan = page(synced(one, "Beans", "Peas"), synced(two, "Mint"));
  const list = page(synced(two, "Mint"), synced(one, "Beans", "Peas"));
  const agent: ChangedBy = { by: { kind: "session", sessionId: "s" }, client: null, turn: "t" };
  rewrite(plan, agent, synced(one, "Broad beans", "Peas"), synced(two, "Mint"));
  rewrite(list, agent, synced(two, "Fresh mint"), synced(one, "Broad beans", "Peas"), "More");
  // The person goes on in it meanwhile.
  rewrite(plan, person, synced(one, "Broad beans", "Peas too"), synced(two, "Fresh mint"));
  expect(says(list)).toEqual(["[Fresh mint]", "[Broad beans|Peas too]", "More"]);
  const turns = new Map([plan, list].map((id) => [id, new Set(["t"])]));
  pages.together(person, (all) => all.takeBack({ turns, going: () => [] }));
  expect(says(plan)).toEqual(["[Beans|Peas too]", "[Mint]"]);
  expect(says(list)).toEqual(["[Mint]", "[Beans|Peas too]"]);
});

test("Undo of single changes does the same", () => {
  const plan = page(synced(one, "Beans"));
  const list = page(synced(one, "Beans"));
  const changes = rewrite(plan, person, synced(one, "Beans", "Peas"));
  pages.together(person, (all) => all.takeBack({ changes: new Set(changes) }));
  expect([says(plan), says(list)]).toEqual([["[Beans]"], ["[Beans]"]]);
});

test("a Page in the Trash comes back with what the others say by then", () => {
  const trash = new Trash({
    db: stores.db,
    projects,
    pages,
    workspaces: { removed: () => [], restore: () => {}, forget: () => {} } as never,
    layouts: { forgetPages: () => {} } as never,
    now: () => now,
  });
  const plan = page(synced(one, "Beans"));
  const list = page(synced(one, "Beans"));
  trash.removePage(list, person.by);
  expect(pages.withSyncedBlock(one)).toEqual([plan]);
  rewrite(plan, { by: { kind: "session", sessionId: "s" }, client: null }, synced(one, "Peas"));
  pages.restoreFromTrash(list, person);
  expect(says(list)).toEqual(["[Peas]"]);
});

test("a Version goes back in its Page alone: a synced block stays as it is in the others", () => {
  const plan = page("Old", synced(one, "Beans"), synced(two, "Mint"));
  const list = page(synced(one, "Beans"));
  const [version] = pages.versions(plan);
  now += 60 * 60_000;
  rewrite(plan, person, "New", synced(one, "Peas"), synced(two, "Sage"));
  const restoring = new Restoring({ db: stores.db, pages, today: () => "2027-01-01" });
  restoring.restore({ pageId: plan, versionId: version!.id }, person);
  // The second stands nowhere else.
  expect(says(plan)).toEqual(["Old", "[Peas]", "[Mint]"]);
  expect(says(list)).toEqual(["[Peas]"]);
});
