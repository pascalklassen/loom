// Says that a row's day or its time is near, as the `remind` of a Date or a Formula has it, or
// the reminder that a value or a Date in a text has of its own: to every Device that takes notifications, and in every open Loom until the person has seen it. What becomes due by the
// clock is looked for each minute from where the last look ended, also over the time Loom was
// off. Only that counts: a reminder or a day that is set up once its time has passed says
// nothing.
//
// Titles, days and the line that a Date stands in leave Loom with it, and nothing else; the log has none of it.

import {
  isTemplate,
  rowsIn,
  spanOf,
  type DatabaseSetup,
  type Day,
  type Page,
  type Property,
  type Reminded,
  type ValuesOfRow,
} from "@loom/contract";
import {
  comingReminders,
  dueReminders,
  isDone,
  mayBeDue,
  propertiesOf,
  remindedInWords,
  type DueReminder,
  type Moment,
  type WorkedOut,
} from "@loom/databases";
import type { Clock } from "../clock.ts";
import {
  databasesWithTimes,
  rowsWithTimes,
  setupOf,
  valuesOf,
  valuesOfRows,
} from "../databases/database-table.ts";
import { workedOutIn } from "../databases/work-out.ts";
import type { Database, WriteTransaction } from "../db/database.ts";
import { LiveList } from "../live-list.ts";
import type { Notifier } from "../notifications/notifier.ts";
import type { PageChanged, Pages } from "../pages/pages.ts";
import { forThePerson } from "../settings/for-the-person.ts";
import { dayAt, momentAt } from "../today.ts";
import {
  dueInTexts,
  hasTextReminders,
  onceEach,
  saidOf,
  type SaidInText,
} from "./text-reminders.ts";
import type { Trash } from "../trash/trash.ts";

export interface RemindersOptions {
  db: Database;
  pages: Pages;
  trash: Trash;
  clock: Clock;
  /** Whether a Workspace is closed, and its Pages with it. */
  isClosed: (workspaceId: string) => boolean;
  notifier: Pick<Notifier, "remind">;
}

/** One message to come. */
export interface ComingReminder {
  moment: Moment;
  title: string;
  /** The Date it goes by. */
  propertyId: string;
  /** The Pages it is about. */
  rows: string[];
}

/** One is at most this late. */
const lookEveryMs = 10_000;
/** What is typed changes a title many times. */
const gatherMs = 300;
/** No longer than this is a Device tried that can't be reached. */
const daySeconds = 24 * 60 * 60;

export class Reminders {
  readonly live: LiveList<Reminded>;
  readonly #options: RemindersOptions;
  /** What those who look know. */
  #told = new Map<string, Reminded>();
  #lookedAt: Moment | null = null;
  /** There was nothing to look for, and so no last look is kept. */
  #isIdle = false;
  #timer: NodeJS.Timeout | null = null;
  #stopClock: () => void = () => {};

  constructor(options: RemindersOptions) {
    this.#options = options;
    this.live = new LiveList(() => [...this.#told.values()]);
  }

  /** Says what was missed, and from then on what becomes due. */
  start(): void {
    const { clock, pages, trash } = this.#options;
    this.#look();
    this.#tell();
    this.#stopClock = clock.every(lookEveryMs, () => this.#look());
    pages.onChanged((changed) => {
      // From now on it counts, and not from the next minute.
      const isFirst =
        this.#isIdle && changed.some(({ edit }) => /^(?:steps|made)$/.test(edit.type));
      if (isFirst || changed.some(mayRemind)) this.#look({ again: true });
      this.#tellSoon();
    });
    trash.live.stream.onPublished(() => this.#tellSoon());
  }

  stop(): void {
    this.#stopClock();
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
  }

  /** The person has seen it, and what else is said for that day has its own turn. */
  seen(id: string): { id: string } {
    const { property, day } = idOf.read(id);
    this.#options.db.write((tx) =>
      tx.run(
        "UPDATE reminders_given SET seen = 1 WHERE property_id = ? AND day = ?",
        property,
        day,
      ),
    );
    this.#tell();
    return { id };
  }

  /**
   * What will be said of a Database's rows through a day while nothing changes, as Claude is
   * told it. Null where none is, whatever its Dates say: in a Template, in a closed
   * Workspace and in the Trash.
   */
  coming(databaseId: string, until: Day): ComingReminder[] | null {
    const setup = this.#setupOf(databaseId);
    if (!setup) return null;
    const now = momentAt(this.#options.clock.now());
    return comingReminders(this.#table(databaseId, setup), now, until).flatMap(({ moment, due }) =>
      this.#gathered(due).map((reminded) => ({
        moment,
        title: remindedInWords(reminded, moment.slice(0, 10)).title,
        propertyId: reminded.propertyId!,
        rows: reminded.rows.map(({ id }) => id),
      })),
    );
  }

  /** `again`: also when this minute was looked at. */
  #look({ again = false } = {}): void {
    const { db, clock } = this.#options;
    const now = momentAt(clock.now());
    if (now === this.#lookedAt && !again) return;
    this.#lookedAt = now;
    const reminding = db.all<{ id: string }>(
      `SELECT DISTINCT database_id AS id FROM properties
       WHERE type IN ('date', 'formula') AND taken_back = 0 AND setup ->> '$.remind' IS NOT NULL`,
    );
    const databases = new Set([
      ...reminding.map(({ id }) => id),
      ...databasesWithTimes(db, dayAt(clock.now())),
    ]);
    const kept = db.get<{ until: Moment }>("SELECT until FROM reminders_looked");
    const from = kept?.until ?? now;
    this.#isIdle = databases.size === 0 && !hasTextReminders(db, now.slice(0, 10));
    if (this.#isIdle) {
      // Whoever sets up the first one doesn't ask for what was before it.
      if (kept) db.write((tx) => tx.run("DELETE FROM reminders_looked"));
      return;
    }
    const [rows, texts] = db.write((tx) => {
      const day = now.slice(0, 10);
      tx.run("INSERT OR REPLACE INTO reminders_looked (only_one, until) VALUES (1, ?)", now);
      tx.run("DELETE FROM reminders_given WHERE day < ?", day);
      // What was said is said, also where the clock was put back.
      return [
        [...databases].flatMap((id) =>
          this.#dueIn(id, from, now).filter((each) => keepSaid(tx, each)),
        ),
        onceEach(dueInTexts(db, from, now).filter(({ page }) => this.#text(page))).filter((each) =>
          keepSaid(tx, { ...each, property: each.page }),
        ),
      ] as const;
    });
    for (const each of [...this.#gathered(rows), ...this.#inTexts(texts)]) this.#notify(each, now);
    this.#tell();
  }

  #dueIn(databaseId: string, from: Moment, to: Moment): DueReminder[] {
    const setup = this.#setupOf(databaseId);
    if (!setup) return [];
    if (mayBeDue(setup, from, to)) return dueReminders(this.#table(databaseId, setup), from, to);
    // At most minutes only the few rows that have a time can have something to say.
    const rows = rowsWithTimes(this.#options.db, databaseId, to.slice(0, 10));
    return dueReminders({ setup, rows: rows.filter(({ page }) => this.#row(page)) }, from, to);
  }

  /** How a Database is set up; null where nothing is said of its rows. */
  #setupOf(databaseId: string): DatabaseSetup | null {
    return this.#open(databaseId) ? setupOf(this.#options.db, databaseId) : null;
  }

  /** What its reminders go by: the days that its rows hold, and those that Formulas give. */
  #table(databaseId: string, setup: DatabaseSetup): { setup: DatabaseSetup; rows: ValuesOfRow[] } {
    if (!propertiesOf(setup).some(isWorkedOut)) {
      const rows = valuesOfRows(this.#options.db, databaseId);
      return { setup, rows: rows.filter(({ page }) => this.#row(page)) };
    }
    const worked = this.#workedOut(databaseId);
    if (!worked) return { setup, rows: [] };
    // A Formula can give a day for a row that holds nothing.
    const rows = rowsIn(this.#options.pages.list(), { id: databaseId });
    return {
      setup: worked.setup,
      rows: rows.map(({ id }) => ({ page: id, values: worked.valuesOf(id) })),
    };
  }

  /** With what its Formulas give right now. */
  #workedOut(databaseId: string): WorkedOut<DatabaseSetup> | null {
    const { db, pages, clock } = this.#options;
    const today = dayAt(clock.now());
    return workedOutIn(db, { databaseId, pages: () => pages.list(), today });
  }

  /** The Database, unless it is in the Trash, in a Template or in a closed Workspace. */
  #open(databaseId: string): Page | undefined {
    const { pages, isClosed } = this.#options;
    const database = pages.find(databaseId);
    if (!database || database.template !== undefined) return undefined;
    return database.workspaceId !== null && isClosed(database.workspaceId) ? undefined : database;
  }

  #row(pageId: string): Page | undefined {
    const row = this.#options.pages.find(pageId);
    return row && !isTemplate(row) ? row : undefined;
  }

  /** A Page whose text reminds, by the same rule. */
  #text(pageId: string): Page | undefined {
    return this.#row(pageId) && this.#open(pageId);
  }

  /** What a text says together: all of it for one day. */
  #inTexts(said: readonly SaidInText[]): Reminded[] {
    const { db, pages } = this.#options;
    const byDay = Map.groupBy(said, ({ page, day }) => idOf.write({ property: page, day }));
    return [...byDay].flatMap(([id, all]) => {
      const { page: pageId, day } = all[0]!;
      const page = this.#text(pageId);
      if (!page) return [];
      const moments = new Set(all.map(({ moment }) => moment));
      const now = saidOf(db, page, { text: pages.read(pageId), day, moments });
      return now ? [{ id, ...now }] : [];
    });
  }

  /** What is said together: all of one Date for one day. */
  #gathered(due: readonly Said[]): Reminded[] {
    return [...Map.groupBy(due, idOf.write)].flatMap(([id, all]): Reminded[] => {
      const { property: propertyId, day } = all[0]!;
      const times = new Map(all.map(({ page, at }) => [page, at]));
      const timeOf = ({ id: page }: Page) => times.get(page) ?? "";
      const rows = [...times.keys()]
        .flatMap((page) => this.#row(page) ?? [])
        .toSorted((a, b) => timeOf(a).localeCompare(timeOf(b)) || a.position - b.position);
      const database = rows[0]?.parentId && this.#open(rows[0].parentId);
      if (!database) return [];
      const said = rows.map((row) => ({ ...named(row), at: timeOf(row) || undefined }));
      return [{ id, in: named(database), propertyId, day, rows: said }];
    });
  }

  #notify(reminded: Reminded, now: Moment): void {
    const { id, rows, in: place, day } = reminded;
    const today = now.slice(0, 10);
    const { title, body } = forThePerson(this.#options.db, () => remindedInWords(reminded, today));
    const over = new Date(`${day}T23:59:59`).getTime() - this.#options.clock.now();
    this.#options.notifier.remind(
      id,
      {
        title,
        body,
        // By its moment: one that comes later takes no earlier one away.
        tag: `remind:${id}:${now}`,
        path: `/pages/${rows.length === 1 ? rows[0]!.id : place.id}`,
      },
      Math.min(daySeconds, Math.max(60, Math.round(over / 1000))),
    );
  }

  #tellSoon(): void {
    if (this.#timer !== null || this.#told.size === 0) return;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      this.#tell();
    }, gatherMs);
    this.#timer.unref();
  }

  /** Brings what is open in line: titles change, days are moved, and rows get done. */
  #tell(): void {
    const { db, clock } = this.#options;
    const today = momentAt(clock.now()).slice(0, 10);
    const unseen = db
      .all<{ property: string; page: string; day: string }>(
        `SELECT DISTINCT property_id AS property, page_id AS page, day FROM reminders_given
         WHERE seen = 0 AND day >= ? AND property_id <> page_id ORDER BY day`,
        today,
      )
      .flatMap(this.#asItIsNow());
    const inTexts = db.all<SaidInText>(
      `SELECT page_id AS page, day, moment FROM reminders_given
       WHERE seen = 0 AND day >= ? AND property_id = page_id ORDER BY day, page_id`,
      today,
    );
    const all = [...this.#gathered(unseen), ...this.#inTexts(inTexts)];
    const now = new Map(all.map((each) => [each.id, each]));
    const before = this.#told;
    this.#told = now;
    for (const [id, each] of now) {
      if (JSON.stringify(before.get(id)) !== JSON.stringify(each)) this.live.upserted(each);
    }
    for (const id of before.keys()) if (!now.has(id)) this.live.removed(id);
  }

  /**
   * What was said of a row, with its time by now; nothing once its day is another, or it is
   * done. A Database is worked out once for all that is asked, and only where a Formula gives
   * the day.
   */
  #asItIsNow() {
    const { db } = this.#options;
    const known = new Map<string, WorkedOut<DatabaseSetup> | null>();
    const workedOut = (databaseId: string) => {
      if (!known.has(databaseId)) known.set(databaseId, this.#workedOut(databaseId));
      return known.get(databaseId);
    };
    return ({ property, page, day }: Omit<Said, "at">): Said[] => {
      const databaseId = this.#row(page)?.parentId;
      const setup = databaseId ? setupOf(db, databaseId) : null;
      const its = setup && propertiesOf(setup).find(({ id }) => id === property);
      if (!databaseId || !its) return [];
      const values =
        its.type === "formula" ? workedOut(databaseId)?.valuesOf(page) : valuesOf(db, page);
      const span = values && spanOf(values[property]);
      if (!values || span?.from !== day || isDone(setup, values)) return [];
      return [{ property, page, day, at: span.at }];
    };
  }
}

/** What is said of a row. */
type Said = Pick<DueReminder, "property" | "page" | "day" | "at">;

/** Whether it reminds of what a Formula gives. */
const isWorkedOut = ({ type, remind }: Property) => type === "formula" && remind !== undefined;
const mayRemind = ({ edit }: PageChanged) =>
  (edit.type === "setup" && edit.of === "property") ||
  (edit.type === "value" && saysMore(edit.value)) ||
  (edit.type === "made" && Object.values(edit.content?.values ?? {}).some(saysMore));
/** Whether it is a Date with a time or with a reminder of its own. */
const saysMore = (value: unknown) => {
  const span = spanOf(value);
  return span?.at !== undefined || span?.remind !== undefined;
};
const named = ({ id, title }: Page) => ({ id, title });

/** Keeps that this is said; a text says it by its Page, in place of a Property. False when it was before. */
function keepSaid(
  tx: WriteTransaction,
  { property, page, day, moment }: Pick<DueReminder, "property" | "page" | "day" | "moment">,
): boolean {
  const its = [property, page, day, moment];
  const was = tx.get(
    `SELECT 1 FROM reminders_given
     WHERE property_id = ? AND page_id = ? AND day = ? AND moment = ?`,
    ...its,
  );
  if (was !== undefined) return false;
  tx.run(
    "INSERT INTO reminders_given (property_id, page_id, day, moment) VALUES (?, ?, ?, ?)",
    ...its,
  );
  return true;
}

/** One message is told from others by its Date and the day. */
const idOf = {
  write: ({ property, day }: Pick<DueReminder, "property" | "day">) => `${property}:${day}`,
  read: (id: string) => ({ property: id.slice(0, -11), day: id.slice(-10) }),
};
