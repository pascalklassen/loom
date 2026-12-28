// The format of the Pages kept: one in an older format is brought up to this
// build's as the server starts, once.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { PageMigration } from "@loom/pages";
import { openStores, type Stores } from "../db/stores.ts";
import { Projects } from "../projects/projects.ts";
import { Pages } from "./pages.ts";

let dataDir: string;
let stores: Stores;
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-pages-"));
  stores = openStores(dataDir);
});
afterEach(() => {
  stores.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const here = { by: { kind: "person" }, client: "here" } as const;

/** The Pages as a server that knows these migrations starts with them. */
const startedWith = (migrations: readonly PageMigration[]) =>
  new Pages({
    db: stores.db,
    hasProject: () => true,
    workspace: () => undefined,
    now: () => 1000,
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
