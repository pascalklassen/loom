// The Templates that make rows by themselves (docs/adr/0011). `#bringInLine` is the one
// place that does it: it makes what is planned and isn't there, has the rows to come follow
// their Template, and takes away those that aren't planned any more. Asked again it changes
// nothing, so whatever may have changed something just asks: the start, midnight, a change
// to a Template or to its Database, and what comes out of the Trash.

import {
  insideOf,
  isTemplate,
  pageTitle,
  type DatabaseSetup,
  type Day,
  type Page,
  type Property,
  type Repeat,
  type RowValues,
  type StoredValue,
} from "@loom/contract";
import {
  broughtInLine,
  listIn,
  nextDays,
  propertiesOf,
  repeatDateOf,
  repeatOf,
  sameValue,
  settled,
} from "@loom/databases";
import { linkTrouble, setupOf, valuesOf } from "../databases/database-table.ts";
import { setRepeatOf } from "../databases/databases.ts";
import type { Database, WriteTransaction } from "../db/database.ts";
import { PageError } from "../pages/page-error.ts";
import type { ChangedBy, PageChanged, Pages } from "../pages/pages.ts";
import type { TitleOf } from "../pages/filled-titles.ts";
import type { Today } from "../today.ts";
import type { Trash } from "../trash/trash.ts";
import {
  forgetTemplate,
  keepRow,
  lookedAt,
  lookedOn,
  lookNoMore,
  madeBy,
  repeating,
  rowsOf,
  type Given,
  type KeptRow,
  type MadeWith,
} from "./repeated-rows.ts";

export interface RepeatsOptions {
  db: Database;
  pages: Pages;
  trash: Trash;
  today: Today;
  /** Whether a Workspace is closed, and its Pages with it. */
  isClosed: (workspaceId: string) => boolean;
}

/** A Template is typed on for a while, and what comes out of the Trash comes one by one. */
const gatherMs = 300;

export class Repeats {
  readonly #options: RepeatsOptions;
  #timer: NodeJS.Timeout | null = null;

  constructor(options: RepeatsOptions) {
    this.#options = options;
    const { pages, trash, today } = options;
    pages.onChanged((changed) => {
      // What was just set up shows its rows at once.
      if (changed.some(isRepeat)) this.#lookIn(0);
      else if (changed.some(mayMatter)) this.#lookIn(gatherMs);
    });
    trash.live.stream.onPublished(() => this.#lookIn(gatherMs));
    today.stream.onPublished(() => this.look());
  }

  /** Brings the rows of every Template in line with it. */
  look(): void {
    this.stop();
    const { db } = this.#options;
    for (const id of repeating(db)) {
      try {
        db.write((tx) => this.#bringInLine(tx, id));
      } catch (error) {
        // The others go on, and this one is asked again the next time.
        console.error(`[repeats] the Template ${id}:`, error);
      }
    }
  }

  stop(): void {
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
  }

  #lookIn(ms: number): void {
    if (this.#timer !== null && ms > 0) return;
    this.stop();
    this.#timer = setTimeout(() => this.look(), ms);
    this.#timer.unref();
  }

  /** Makes a Template from a row that repeats like this. The row stands for its first day. */
  repeatRow(
    { pageId, repeat }: { pageId: string; repeat: Repeat },
    by: ChangedBy,
  ): { template: Page; changes: number[] } {
    const { db, pages } = this.#options;
    return db.write((tx) => {
      const row = pages.find(pageId);
      const setup = row?.parentId ? setupOf(db, row.parentId) : null;
      if (!row || !setup || isTemplate(row)) {
        throw new PageError("invalid", "Only a row of a Database can repeat.");
      }
      const template = pages.saveAsTemplate(pageId, by);
      const { changes } = pages.together(by, (together) => {
        setRepeatOf(db, together, row.parentId!, template.id, repeat);
        return { changes: together.changes() };
      });
      const date = repeatDateOf(setup, repeat);
      const its = date && valuesOf(db, pageId)[date.id];
      const day = typeof its === "string" ? its : nextDays(repeat, repeat.from, 1)[0]!;
      keepRow(tx, template.id, { day, pageId, state: "theirs", madeWith: null });
      return { template, changes };
    });
  }

  /** The Template that made a row by itself, and for which day; null for any other Page. */
  madeBy(pageId: string): { template: string; day: Day } | null {
    return madeBy(this.#options.db, pageId) ?? null;
  }

  #bringInLine(tx: WriteTransaction, templateId: string): void {
    const { db, pages, trash, today, isClosed } = this.#options;
    const kept = db.get<{ parent_id: string | null }>(
      "SELECT parent_id FROM pages WHERE id = ?",
      templateId,
    );
    if (!kept) return forgetTemplate(tx, templateId);
    // One of a Project makes no rows.
    if (kept.parent_id === null) return lookNoMore(tx, templateId);
    const database = pages.find(kept.parent_id);
    const setup = database && setupOf(db, database.id);
    // It catches up once it is back.
    if (!setup) return;
    const template = pages.find(templateId);
    const repeat = repeatOf(setup, templateId);
    if (repeat) {
      if (!template || database.template !== undefined) return;
      if (database.workspaceId !== null && isClosed(database.workspaceId)) return;
      // A day has one note, and "Today" makes it.
      if (pages.keepsDailyNotes(database.id)) return;
    }

    const { day: now } = today;
    const its = template && this.#given(template, setup);
    const date = repeat ? repeatDateOf(setup, repeat) : undefined;
    /** What the row of a day is given: what its Template has, and the day. */
    const given = its && givenEachDay(its, date, pages.titlesFrom(template));
    const rows = rowsOf(db, templateId);
    const byDay = new Map(rows.map((row) => [row.day, row]));
    const seen = rows.map((row) => {
      // Nothing follows any more for one that is over.
      if (row.state === "theirs" || (row.state === "made" && row.day < now)) {
        return { day: row.day, state: row.state, page: "there", isChanged: true } as const;
      }
      const page = pages.find(row.pageId);
      const isKept = db.get("SELECT 1 FROM pages WHERE id = ?", row.pageId) !== undefined;
      return {
        day: row.day,
        state: row.state,
        page: page ? "there" : isKept ? "trash" : "gone",
        isChanged: !page || this.#isChanged(page, database, setup, row, given?.(row.day)),
      } as const;
    });
    const line = broughtInLine(repeat, now, lookedOn(db, templateId), seen);

    const became = (days: readonly Day[], state: KeptRow["state"]) => {
      for (const day of days) keepRow(tx, templateId, { ...byDay.get(day)!, state });
      return days.map((day) => byDay.get(day)!.pageId);
    };
    became(line.leave, "theirs");
    const back = became(line.bringBack, "made");
    if (back.length > 0)
      trash.restorePages(back, byLoom(`Planned again by “${titleOf(template)}”`));
    const goes = became(line.letGo, "away");
    if (goes.length > 0) trash.removePages(goes, byLoom());
    if (!repeat || !template || !given) return lookNoMore(tx, templateId);
    const gone = new Set([...line.letGo, ...line.leave]);
    const follow = rows.filter(({ day }) => day >= now && !gone.has(day));
    this.#follow(tx, template, setup, follow, given);
    this.#make(tx, template, database, line.make, given, date);
    lookedAt(tx, templateId, now);
  }

  /** What a Template has for its rows. */
  #given(template: Page, setup: DatabaseSetup): Given {
    const held = this.#held(template);
    const values = propertiesOf(setup).map((each) => [
      each.id,
      settled(each, held[each.id] ?? null),
    ]);
    return { ...held, ...(Object.fromEntries(values) as Given) };
  }

  #held = (page: Page): Given => ({
    title: page.title,
    icon: page.icon,
    ...valuesOf(this.#options.db, page.id),
  });

  /**
   * Whether anyone changed a row since it was made. What its Database changed in it, as with
   * a value that was deleted, is the same in its Template by then.
   */
  #isChanged(
    page: Page,
    database: Page,
    setup: DatabaseSetup,
    { madeWith }: KeptRow,
    given: Given | undefined,
  ): boolean {
    const { db } = this.#options;
    if (page.parentId !== database.id || !madeWith) return true;
    const held = this.#held(page);
    const isTheirs = (key: string) =>
      !isSame(held, madeWith.held, key) && !(given && isSame(held, given, key));
    if (whatFollows(setup).some(isTheirs)) return true;
    const inside = db.get<{ pages: number; changed: number }>(
      `WITH RECURSIVE under (id) AS (
         SELECT ?1 UNION SELECT pages.id FROM pages JOIN under ON pages.parent_id = under.id
       )
       SELECT count(*) - 1 AS pages,
         total(version > 0 OR (id != ?1 AND updated_at != created_at)) AS changed
       FROM pages WHERE id IN (SELECT id FROM under) AND trashed_with IS NULL`,
      page.id,
    )!;
    if (inside.changed > 0 || inside.pages !== madeWith.inside) return true;
    // Someone works on it.
    return db.get("SELECT 1 FROM workspaces WHERE source ->> 'pageId' = ?", page.id) !== undefined;
  }

  /** Gives rows to come what changed in their Template, where they still hold what they were made with. */
  #follow(
    tx: WriteTransaction,
    template: Page,
    setup: DatabaseSetup,
    rows: readonly KeptRow[],
    givenOn: (day: Day) => Given,
  ): void {
    const { db, pages } = this.#options;
    const properties = new Map(propertiesOf(setup).map((each) => [each.id, each]));
    pages.together(byLoom(`Changed as the Template “${titleOf(template)}” was`), (together) => {
      for (const row of rows) {
        const page = pages.find(row.pageId);
        const { madeWith } = row;
        if (row.state === "theirs" || !madeWith || page?.parentId !== template.parentId) continue;
        const [held, given] = [this.#held(page), givenOn(row.day)];
        const now: MadeWith = {
          ...madeWith,
          held: { ...madeWith.held },
          given: { ...madeWith.given },
        };
        for (const key of whatFollows(setup)) {
          const to = given[key] ?? null;
          if (!isSame(held, given, key)) {
            const mayFollow = isSame(held, madeWith.held, key);
            if (!mayFollow || isSame(given, madeWith.given, key)) continue;
            const property = properties.get(key);
            if (key === "title") together.retitle(page.id, String(to));
            else if (key === "icon") together.setIcon(page.id, template.icon);
            // A link to what is inside the Template stays the row's own.
            else if (linkTrouble(db, property!, linksOf(property!.type, to), page)) continue;
            else together.setValue(page.id, key, to);
          }
          now.given[key] = to;
          now.held[key] = to;
        }
        if (!sameWith(now, madeWith)) keepRow(tx, template.id, { ...row, madeWith: now });
      }
    });
  }

  /** Makes the rows for these days: after the others, the nearest first. */
  #make(
    tx: WriteTransaction,
    template: Page,
    database: Page,
    days: readonly Day[],
    givenOn: (day: Day) => Given,
    date: Property | undefined,
  ): void {
    if (days.length === 0) return;
    const { db, pages } = this.#options;
    const last = db.get<{ position: number | null }>(
      "SELECT max(position) AS position FROM pages WHERE parent_id = ?",
      database.id,
    )!;
    pages.together(byLoom(`Made by the Template “${titleOf(template)}”`), (together) => {
      for (const [index, day] of days.entries()) {
        const { id } = together.create({
          ...insideOf(database),
          from: template.id,
          title: String(givenOn(day)["title"]),
          position: (last.position ?? 0) + index + 1,
          ...(date ? { values: { [date.id]: day } } : {}),
        });
        const inside = db.get<{ pages: number }>(
          `WITH RECURSIVE under (id) AS (
             SELECT ? UNION SELECT pages.id FROM pages JOIN under ON pages.parent_id = under.id
           ) SELECT count(*) - 1 AS pages FROM under`,
          id,
        )!;
        const held = this.#held(pages.find(id)!);
        const madeWith = { held, given: givenOn(day), inside: inside.pages };
        keepRow(tx, template.id, { day, pageId: id, state: "made", madeWith });
      }
    });
  }
}

/** What the row of each day is given, worked out once: the day, and the title it makes. */
function givenEachDay(
  its: Given,
  date: Property | undefined,
  titled: TitleOf | undefined,
): (day: Day) => Given {
  const known = new Map<Day, Given>();
  return (day) => {
    const before = known.get(day);
    if (before) return before;
    const { title, icon, ...values } = its;
    const held = date ? { ...values, [date.id]: day } : values;
    const given = { ...held, icon: icon ?? null, title: titled ? titled(asHeld(held)) : title! };
    known.set(day, given);
    return given;
  };
}
/** Without what is empty, as a row holds it. */
const asHeld = (values: Given): RowValues =>
  Object.fromEntries(
    Object.entries(values).flatMap(([id, value]) => (value === null ? [] : [[id, value]])),
  );
const titleOf = (template: Page | undefined) => (template ? pageTitle(template) : "");
const byLoom = (what?: string): ChangedBy => ({
  by: { kind: "loom" },
  client: null,
  ...(what === undefined ? {} : { reason: { type: "did", what } }),
});

const whatFollows = (setup: DatabaseSetup): string[] => [
  "title",
  "icon",
  ...propertiesOf(setup).map(({ id }) => id),
];
const isSame = (one: Given, other: Given, key: string) =>
  sameValue(one[key] ?? null, other[key] ?? null);
const sameWith = (one: MadeWith, other: MadeWith) => JSON.stringify(one) === JSON.stringify(other);
const linksOf = (type: string, value: StoredValue | null) =>
  type === "pages" ? listIn(value) : [];

const isRepeat = ({ edit }: PageChanged) => edit.type === "setup" && edit.of === "template";
/** Whether a change may be one that rows to come follow. What a Template says isn't. */
const mayMatter = ({ page, edit }: PageChanged) =>
  edit.type === "setup" || edit.type === "moved" || (isTemplate(page) && edit.type !== "steps");
