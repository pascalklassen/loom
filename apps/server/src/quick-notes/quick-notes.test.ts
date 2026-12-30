// The due date of a Task, which no window can mark in a Database yet: it is given as the
// Database is made. The rest of Quick note is in quick-notes-wire.test.ts.

import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { directlyIn, insideOf } from "@loom/contract";
import { newSetup } from "@loom/databases";
import { linesAsBlocks } from "@loom/pages";
import { docOf } from "@loom/pages/markdown";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Clock } from "../clock.ts";
import { DailyNotes } from "../daily-notes/daily-notes.ts";
import { valuesOf } from "../databases/database-table.ts";
import { openStores, type Stores } from "../db/stores.ts";
import { Pages } from "../pages/pages.ts";
import { Projects } from "../projects/projects.ts";
import { Today } from "../today.ts";
import { Trash } from "../trash/trash.ts";
import { QuickNotes } from "./quick-notes.ts";

const now = () => new Date(2026, 11, 28, 14, 5).getTime();

let dataDir: string;
let stores: Stores;
let pages: Pages;
let dailyNotes: DailyNotes;
let quickNotes: QuickNotes;
let projectId: string;
beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-quick-"));
  stores = openStores(dataDir);
  const { db } = stores;
  const clock: Clock = { now, every: () => () => {} };
  const projects = new Projects(db);
  projectId = (await projects.add({ name: "Moving" })).id;
  pages = new Pages({ db, hasProject: () => true, workspace: () => undefined, now });
  const trash = new Trash({
    db,
    projects,
    pages,
    workspaces: { stopIn: () => Promise.resolve(), forgetProject: () => () => {} },
    layouts: { forgetProject: () => {} },
    now,
  });
  dailyNotes = new DailyNotes({ db, pages, trash, today: new Today(clock) });
  quickNotes = new QuickNotes({ db, pages, projects, trash, dailyNotes, now });
});
afterEach(() => {
  stores.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const person = { by: { kind: "person" }, client: null } as const;

test("a Task's day goes into the Date that is marked as the due date, and into no other", () => {
  const setup = newSetup(
    [
      { name: "Status", type: "status" },
      { name: "Started", type: "date" },
      { name: "Due", type: "date" },
    ],
    randomUUID,
  );
  const due = setup.properties[2]!.id;
  const database = pages.create(
    { ...directlyIn(projectId), title: "Tasks", setup: { ...setup, dueDate: due } },
    person,
  );
  expect(quickNotes.taskDatabases()).toMatchObject({
    databases: [
      { id: database.id, title: "Tasks", projectId, projectName: "Moving", hasDueDate: true },
    ],
    last: null,
  });
  const answer = quickNotes.write(
    {
      id: randomUUID(),
      writtenAt: now(),
      text: "Hand over the keys",
      files: [],
      task: { databaseId: database.id, due: "2026-12-29" },
    },
    person,
  );
  const { page } = answer as Extract<typeof answer, { outcome: "written" }>;
  expect(valuesOf(stores.db, page!.id)).toEqual({
    [setup.properties[0]!.id]: setup.properties[0]!.options![0]!.id,
    [due]: "2026-12-29",
  });
});

test("a Task starts from the Template for every new row, what the note says after its text", () => {
  const setup = newSetup([{ name: "Status", type: "status" }], randomUUID);
  const database = pages.create({ ...directlyIn(projectId), title: "Tasks", setup }, person);
  const template = pages.create(
    { ...insideOf(database), title: "Errand", doc: docOf(linesAsBlocks("Who:")), template: true },
    person,
  );
  pages.together(person, ({ setUp }) =>
    setUp(database.id, {
      type: "setup",
      of: "database",
      id: database.id,
      field: "everyTemplate",
      to: template.id,
    }),
  );
  const saysOf = (text: string) => {
    const task = { databaseId: database.id, due: null };
    const note = { id: randomUUID(), writtenAt: now(), text, files: [], task };
    const answer = quickNotes.write(note, person);
    const { page } = answer as Extract<typeof answer, { outcome: "written" }>;
    return [page!.title, ...pages.read(page!.id).children.map((block) => block.textContent)];
  };
  expect(saysOf("Hand over the keys\nBy noon")).toEqual(["Hand over the keys", "Who:", "By noon"]);
  expect(saysOf("Pack")).toEqual(["Pack", "Who:"]);

  // What the Database is saved as is a Template too, and takes no Tasks.
  pages.saveAsTemplate(database.id, person);
  expect(quickNotes.taskDatabases().databases.map(({ id }) => id)).toEqual([database.id]);
});

test("a Task is never a Database, whatever every new row starts from, also with a title alone", () => {
  const setup = newSetup([{ name: "Status", type: "status" }], randomUUID);
  const database = pages.create({ ...directlyIn(projectId), title: "Tasks", setup }, person);
  const place = { ...insideOf(database), title: "Parts", template: true };
  const template = pages.create({ ...place, setup: newSetup([], randomUUID) }, person);
  const setting = { type: "setup", of: "database", id: database.id } as const;
  pages.together(person, ({ setUp }) =>
    setUp(database.id, { ...setting, field: "everyTemplate", to: template.id }),
  );
  const task = { databaseId: database.id, due: null };
  const note = { id: randomUUID(), writtenAt: now(), text: "Pack", files: [], task };
  expect(quickNotes.write(note, person)).toMatchObject({
    page: { title: "Pack", database: false },
  });
});
