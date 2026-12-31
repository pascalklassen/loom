// The Templates that make rows by themselves (docs/adr/0011). `#bringInLine` is the one
// place that does it: it makes what is planned and isn't there, has the rows to come follow
// their Template, and takes away those that aren't planned any more. Asked again it changes
// nothing, so whatever may have changed something just asks: the start, midnight, a change
// to a Template or to its Database, and what comes out of the Trash.

import {
  firstDay,
  insideOf,
  isTemplate,
  rowsIn,
  partOf,
  stylePartNames,
  type DatabaseSetup,
  type Day,
  type Page,
  type Property,
  type Repeat,
  type RowValues,
  type StoredValue,
  type StylePartName,
} from "@loom/contract";
import { t } from "@loom/language";
import {
  broughtInLine,
  eachIn,
  eachOf,
  listIn,
  movedTo,
  nextDays,
  propertiesOf,
  repeatDateOf,
  repeatFor,
  repeatOf,
  sameValue,
  settled,
  takenValue,
} from "@loom/databases";
import { linkTrouble, setupOf, valuesOf } from "../databases/database-table.ts";
import { setRepeatOf } from "../databases/databases.ts";
import { workedOutIn } from "../databases/work-out.ts";
import type { Database, WriteTransaction } from "../db/database.ts";
import { PageError } from "../pages/page-error.ts";
import type { ChangedBy, PageChanged, Pages } from "../pages/pages.ts";
import type { TitleOf } from "../pages/filled-titles.ts";
import { titleInWords } from "../pages/title-in-words.ts";
import { forThePerson } from "../settings/for-the-person.ts";
import type { Today } from "../today.ts";
import type { Trash } from "../trash/trash.ts";
import {
  copyRepeats,
  forgetTemplate,
  itself,
  keepRow,
  lookAtNone,
  lookedAt,
  lookedFor,
  lookedOn,
  lookNoMore,
  madeBy,
  madeByThemselves,
  repeating,
  rowsOf,
  type Given,
  type KeptRow,
  type MadeFor,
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

/** What a Template makes rows by for one row of another Database, or for itself. */
interface MadeOf {
  repeat: Repeat;
  /** What each has from there: the link to it, and what it takes over. */
  gets: RowValues;
}

interface Bringing {
  database: Page;
  setup: DatabaseSetup;
  /** Undefined while it is in the Trash. */
  template: Page | undefined;
  madeFor: MadeFor;
  /** Null where nothing is planned any more. */
  repeat: Repeat | null;
  /** What the row of a day is given: what its Template has, what it is made for, and the day. */
  given: ((day: Day) => Given) | undefined;
  /** What of that isn't its Template's. */
  ownOn: (day: Day) => RowValues;
}
/** With the Template there. */
type Known = Required<{ [Part in "template" | "given"]: NonNullable<Bringing[Part]> }>;

/** A Template is typed on for a while, and what comes out of the Trash comes one by one. */
const gatherMs = 300;

export class Repeats {
  readonly #options: RepeatsOptions;
  #timer: NodeJS.Timeout | null = null;
  /** The Databases whose rows say what is made for each; `any` once a Formula says it, which can read others. */
  #reads: { databases: Set<string>; any: boolean } = { databases: new Set(), any: false };

  constructor(options: RepeatsOptions) {
    this.#options = options;
    const { pages, trash, today } = options;
    pages.onChanged((changed) => {
      // What was just set up shows its rows at once.
      if (changed.some(isRepeat)) this.#lookIn(0);
      else if (changed.some((each) => mayMatter(each) || this.#isReadIn(each))) {
        this.#lookIn(gatherMs);
      }
    });
    trash.live.stream.onPublished(() => this.#lookIn(gatherMs));
    today.stream.onPublished(() => this.look());
  }

  /** Brings the rows of every Template in line with it. */
  look(): void {
    this.stop();
    const { db } = this.#options;
    this.#reads = { databases: new Set(), any: false };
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

  /** Whether a change may be one to what rows are made for. */
  #isReadIn({ page, edit }: PageChanged): boolean {
    if (edit.type === "steps" || edit.type === "icon" || edit.type === "style") return false;
    return this.#reads.any || (page.parentId !== null && this.#reads.databases.has(page.parentId));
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
        throw new PageError("invalid", () => t("refused.databases.repeatType"));
      }
      const template = pages.saveAsTemplate(pageId, by);
      const date = repeatDateOf(setup, repeat);
      const held = valuesOf(db, pageId);
      const its = date && held[date.id];
      const { changes } = pages.together(by, (together) => {
        // The time and the end that each of its rows is to have.
        if (its !== undefined && firstDay(its) !== its) {
          together.setValue(template.id, date!.id, its);
        }
        setRepeatOf(db, together, row.parentId!, template.id, repeat);
        return { changes: together.changes() };
      });
      const day = firstDay(its) ?? nextDays(repeat, repeat.from, 1)[0]!;
      const [linked = itself] = repeat.each ? listIn(held[repeat.each.by] ?? null) : [];
      const madeFor = { template: template.id, page: linked };
      keepRow(tx, madeFor, { day, pageId, state: "theirs", madeWith: null });
      return { template, changes };
    });
  }

  /**
   * Makes a copy of a Page (`Pages.duplicate`). A Template in a Database that is copied knows
   * the rows it made as the ones beside it, and so makes no second one for their days.
   */
  duplicate(pageId: string, by: ChangedBy): Page {
    const { db, pages } = this.#options;
    return db.write((tx) => {
      const { page, ids } = pages.duplicate(pageId, by);
      copyRepeats(tx, ids);
      return page;
    });
  }

  /** The Template that made a row by itself, and for which day; null for any other Page. */
  madeBy(pageId: string): { template: string; day: Day } | null {
    return madeBy(this.#options.db, pageId) ?? null;
  }

  #bringInLine(tx: WriteTransaction, templateId: string): void {
    const { db, pages, today, isClosed } = this.#options;
    const kept = db.get<{ parent_id: string | null }>(
      "SELECT parent_id FROM pages WHERE id = ?",
      templateId,
    );
    if (!kept) return forgetTemplate(tx, templateId);
    // One of a Project makes no rows.
    if (kept.parent_id === null) return lookAtNone(tx, templateId);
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

    const forEach = repeat ? this.#madeFor(repeat, setup, today.day) : new Map<string, MadeOf>();
    // Nor does anything follow while it isn't known what they are for.
    if (!forEach) return;
    const its = template && this.#given(template, setup);
    const titled = template && pages.titlesFrom(template);
    const date = repeat ? repeatDateOf(setup, repeat) : undefined;
    for (const page of new Set([...lookedFor(db, templateId), ...forEach.keys()])) {
      const one = forEach.get(page);
      this.#bringOneInLine(tx, {
        database,
        setup,
        template,
        madeFor: { template: templateId, page },
        repeat: one?.repeat ?? null,
        given: its && givenEachDay({ ...its, ...one?.gets }, date, titled),
        ownOn: (day) => ({
          ...one?.gets,
          ...(date ? { [date.id]: onDay(its?.[date.id], day) } : {}),
        }),
      });
    }
  }

  /**
   * What a Template makes rows for, by the Page: itself, or each row of another Database that
   * says when it begins. Null while that Database, or what is read there, isn't there.
   */
  #madeFor(repeat: Repeat, setup: DatabaseSetup, today: Day): Map<string, MadeOf> | null {
    if (!repeat.each) return new Map([[itself, { repeat, gets: {} }]]);
    const { db, pages, isClosed } = this.#options;
    const databaseId = eachIn(setup, repeat);
    if (databaseId === undefined) return null;
    this.#reads.databases.add(databaseId);
    const there = pages.list();
    const database = there.find(({ id }) => id === databaseId);
    if (!database || database.template !== undefined) return null;
    if (database.workspaceId !== null && isClosed(database.workspaceId)) return null;
    const worked = workedOutIn(db, { databaseId, pages: () => there, today });
    const each = worked && eachOf(setup, repeat, worked.setup);
    if (!each || "trouble" in each) return null;
    const read = [repeat.each.begins, repeat.each.ends, ...each.takes.map(({ from }) => from.id)];
    this.#reads.any ||= worked.setup.properties.some(
      ({ id, type }) => type === "formula" && read.includes(id),
    );
    // One that was made by itself gets none of its own, or two that make rows for each other
    // would never end.
    const made = madeByThemselves(db);
    const found = new Map<string, MadeOf>();
    for (const row of rowsIn(there, database)) {
      const held = made.has(row.id) ? null : worked.valuesOf(row.id);
      const its = held && repeatFor(repeat, held);
      if (!its) continue;
      const taken = each.takes.flatMap(({ to, from }) => {
        const value = takenValue(to, from, held[from.id]);
        const isThere = value !== null && !linkTrouble(db, to, linksOf(to.type, value), row);
        return isThere ? [[to.id, value] as const] : [];
      });
      const gets = { ...Object.fromEntries(taken), [each.by.id]: [row.id] };
      found.set(row.id, { repeat: its, gets });
    }
    return found;
  }

  /** The rows a Template makes for one row of another Database, or for itself. */
  #bringOneInLine(
    tx: WriteTransaction,
    { database, setup, template, madeFor, repeat, given, ownOn }: Bringing,
  ): void {
    const { db, pages, trash, today } = this.#options;
    const { day: now } = today;
    const rows = rowsOf(db, madeFor);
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
    const line = broughtInLine(repeat, now, lookedOn(db, madeFor), seen);

    const became = (days: readonly Day[], state: KeptRow["state"]) => {
      for (const day of days) keepRow(tx, madeFor, { ...byDay.get(day)!, state });
      return days.map((day) => byDay.get(day)!.pageId);
    };
    became(line.leave, "theirs");
    const back = became(line.bringBack, "made");
    if (back.length > 0)
      trash.restorePages(
        back,
        byLoom(
          forThePerson(db, () => t("server.history.plannedAgain", { template: titleOf(template) })),
        ),
      );
    const goes = became(line.letGo, "away");
    if (goes.length > 0) trash.removePages(goes, byLoom());
    if (!repeat || !template || !given) return lookNoMore(tx, madeFor);
    const gone = new Set([...line.letGo, ...line.leave]);
    const follow = rows.filter(({ day }) => day >= now && !gone.has(day));
    this.#follow(tx, { template, madeFor, setup, given, rows: follow });
    this.#make(tx, { template, madeFor, database, given, ownOn, days: line.make });
    lookedAt(tx, madeFor, now);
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
    ...looksOf(page),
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
    {
      template,
      madeFor,
      setup,
      given: givenOn,
      rows,
    }: Pick<Bringing, "madeFor" | "setup"> & Known & { rows: readonly KeptRow[] },
  ): void {
    const { db, pages } = this.#options;
    const properties = new Map(propertiesOf(setup).map((each) => [each.id, each]));
    pages.together(
      byLoom(
        forThePerson(db, () => t("server.history.changedAs", { template: titleOf(template) })),
      ),
      (together) => {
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
              else if (isStylePart(key)) together.setStyle(page.id, partOf(template.style, key));
              // A link to what is inside the Template stays the row's own.
              else if (linkTrouble(db, property!, linksOf(property!.type, to), page)) continue;
              else together.setValue(page.id, key, to);
            }
            now.given[key] = to;
            now.held[key] = to;
          }
          if (!sameWith(now, madeWith)) keepRow(tx, madeFor, { ...row, madeWith: now });
        }
      },
    );
  }

  /** Makes the rows for these days: after the others, the nearest first. */
  #make(
    tx: WriteTransaction,
    {
      template,
      madeFor,
      database,
      given: givenOn,
      ownOn,
      days,
    }: Pick<Bringing, "madeFor" | "database" | "ownOn"> & Known & { days: readonly Day[] },
  ): void {
    if (days.length === 0) return;
    const { db, pages } = this.#options;
    const last = db.get<{ position: number | null }>(
      "SELECT max(position) AS position FROM pages WHERE parent_id = ?",
      database.id,
    )!;
    pages.together(
      byLoom(forThePerson(db, () => t("server.history.madeBy", { template: titleOf(template) }))),
      (together) => {
        for (const [index, day] of days.entries()) {
          const { title } = givenOn(day);
          const { id } = together.create({
            ...insideOf(database),
            from: template.id,
            title: String(title),
            position: (last.position ?? 0) + index + 1,
            values: ownOn(day),
            asGiven: true,
          });
          const inside = db.get<{ pages: number }>(
            `WITH RECURSIVE under (id) AS (
             SELECT ? UNION SELECT pages.id FROM pages JOIN under ON pages.parent_id = under.id
           ) SELECT count(*) - 1 AS pages FROM under`,
            id,
          )!;
          const held = this.#held(pages.find(id)!);
          const madeWith = { held, given: givenOn(day), inside: inside.pages };
          keepRow(tx, madeFor, { day, pageId: id, state: "made", madeWith });
        }
      },
    );
  }
}

/** What its Date holds on that day: with the time and the end that the Template's has. */
const onDay = (its: StoredValue | null | undefined, day: Day): string =>
  typeof its === "string" ? movedTo(its, day) : day;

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
    const held = date ? { ...values, [date.id]: onDay(values[date.id], day) } : values;
    const given = {
      ...held,
      icon: icon ?? null,
      title: titled ? titled(asHeld(held)) : title!,
    };
    known.set(day, given);
    return given;
  };
}
/** Without what is empty, as a row holds it. */
const asHeld = (values: Given): RowValues =>
  Object.fromEntries(
    Object.entries(values).flatMap(([id, value]) => (value === null ? [] : [[id, value]])),
  );
const titleOf = (template: Page | undefined) => (template ? titleInWords(template) : "");
const byLoom = (what?: string): ChangedBy => ({
  by: { kind: "loom" },
  client: null,
  ...(what === undefined ? {} : { reason: { type: "did", what } }),
});

/** Each part of its look, as JSON. */
const looksOf = ({ style }: Page): Given =>
  Object.fromEntries(
    stylePartNames.map((part) => [part, style?.[part] ? JSON.stringify(style[part]) : null]),
  );
const isStylePart = (key: string): key is StylePartName =>
  (stylePartNames as string[]).includes(key);

const whatFollows = (setup: DatabaseSetup): string[] => [
  "title",
  "icon",
  ...stylePartNames,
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
