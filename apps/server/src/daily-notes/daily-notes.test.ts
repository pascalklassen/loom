// What a Quick note needs of the daily notes, which nothing asks for over the wire yet:
// the note of any day, and a paragraph at its end. The rest is in daily-notes-wire.test.ts.

import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { insideOf } from "@loom/contract";
import { newSetup } from "@loom/databases";
import { readPage } from "@loom/pages";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Clock } from "../clock.ts";
import { setupOf, valuesOf } from "../databases/database-table.ts";
import { openStores, type Stores } from "../db/stores.ts";
import { Pages } from "../pages/pages.ts";
import { Projects } from "../projects/projects.ts";
import { line } from "../testing/written-page.ts";
import { Today } from "../today.ts";
import { Trash } from "../trash/trash.ts";
import { DailyNotes } from "./daily-notes.ts";

const now = () => new Date(2026, 11, 29, 8).getTime();

let dataDir: string;
let stores: Stores;
let pages: Pages;
let notes: DailyNotes;
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-daily-"));
  stores = openStores(dataDir);
  const { db } = stores;
  const clock: Clock = { now, every: () => () => {} };
  pages = new Pages({ db, hasProject: () => true, workspace: () => undefined, now });
  const trash = new Trash({
    db,
    projects: new Projects(db),
    pages,
    workspaces: { stopIn: () => Promise.resolve(), forgetProject: () => () => {} },
    layouts: { forgetProject: () => {} },
    now,
  });
  notes = new DailyNotes({ db, pages, trash, today: new Today(clock) });
});
afterEach(() => {
  stores.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const person = { by: { kind: "person", deviceId: "phone" }, client: null } as const;
const paragraph = (text: string) => readPage({ type: "doc", content: [line(text)] }).children;
const wordsOf = (pageId: string) => {
  const doc = pages.read(pageId);
  return doc.children.map(({ textContent }) => textContent);
};

test("a paragraph goes to the end of the note of its day, which is made first, also for a day in the past", () => {
  const yesterday = "2026-12-28";
  expect(notes.addTo(yesterday, paragraph("21:40 Ask the landlord"), person)).toBeNull();
  notes.keepIn("home", person);

  const note = notes.addTo(yesterday, paragraph("21:40 Ask the landlord"), person)!;
  expect(note.title).toBe("Monday, 28 December 2026");
  expect(wordsOf(note.id)).toEqual(["21:40 Ask the landlord"]);
  expect(notes.addTo(yesterday, paragraph("23:58 And the keys"), person)!.id).toBe(note.id);
  expect(wordsOf(note.id)).toEqual(["21:40 Ask the landlord", "23:58 And the keys"]);
  expect(pages.versions(note.id)[0]).toMatchObject({ by: person.by });

  // Neither is today's.
  expect(notes.known().todaysId).toBeNull();
  expect(notes.noteFor(yesterday, person)!.id).toBe(note.id);
});

test("a day whose note can't take a paragraph gets none", () => {
  notes.keepIn("home", person);
  // A whole text isn't a paragraph of one.
  const text = readPage({ type: "doc", content: [line("fine")] });
  expect(() => notes.addTo("2026-12-28", [text], person)).toThrow("Invalid content");
  expect(pages.list()).toHaveLength(1);
});

test("a Template for every new row is what a day's note starts from, and is itself the note of no day", () => {
  const today = "2026-12-29";
  const database = notes.keepIn("home", person);
  const [day] = setupOf(stores.db, database.id)!.properties;
  const template = pages.create(
    {
      ...insideOf(database),
      title: "Day",
      doc: readPage({ type: "doc", content: [line("Three things:")] }),
      values: { [day!.id]: today },
      template: true,
    },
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
  expect(notes.known().todaysId).toBeNull();

  const note = notes.openToday(person)!;
  expect(note.id).not.toBe(template.id);
  expect(note.title).toBe("Tuesday, 29 December 2026");
  expect(wordsOf(note.id)).toEqual(["Three things:"]);
  expect(valuesOf(stores.db, note.id)).toEqual({ [day!.id]: today });
  const yesterdays = notes.addTo("2026-12-28", paragraph("21:40 Rain"), person)!;
  expect(wordsOf(yesterdays.id)).toEqual(["Three things:", "21:40 Rain"]);

  // Another row that starts from it has no day, as today's is taken.
  const row = pages.create({ ...insideOf(database), title: "Another" }, person);
  expect(valuesOf(stores.db, row.id)).toEqual({});
});

test("a Template for every new row that is a Database is no start for a day's note, which has a text", () => {
  const database = notes.keepIn("home", person);
  const place = { ...insideOf(database), title: "Meals", template: true };
  const template = pages.create({ ...place, setup: newSetup([], randomUUID) }, person);
  const setting = { type: "setup", of: "database", id: database.id } as const;
  pages.together(person, ({ setUp }) =>
    setUp(database.id, { ...setting, field: "everyTemplate", to: template.id }),
  );
  const note = notes.openToday(person)!;
  expect(note.database).toBe(false);
  expect(notes.addTo("2026-12-29", paragraph("21:40 Rain"), person)!.id).toBe(note.id);
  expect(wordsOf(note.id)).toContain("21:40 Rain");
});
