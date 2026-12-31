// Says that a row's day is near, as the `remind` of a Date or a Formula has it: to every Device that takes
// notifications, and in every open Loom until the person has seen it. What becomes due by the
// clock is looked for each minute from where the last look ended, also over the time Loom was
// off. Only that counts: a reminder or a day that is set up once its time has passed says
// nothing.
//
// Titles and days leave Loom with it, and nothing else; the log has none of it.

import {
  firstDay,
  isTemplate,
  rowsIn,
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
import { setupOf, valuesOf, valuesOfRows } from "../databases/database-table.ts";
import { workedOutIn } from "../databases/work-out.ts";
import type { Database, WriteTransaction } from "../db/database.ts";
import { LiveList } from "../live-list.ts";
import type { Notifier } from "../notifications/notifier.ts";
import type { PageChanged, Pages } from "../pages/pages.ts";
import { forThePerson } from "../settings/for-the-person.ts";
import { dayAt, momentAt } from "../today.ts";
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
      if (changed.some(mayRemind)) this.#look({ again: true });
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
      tx.run("UPDATE reminders_said SET seen = 1 WHERE property_id = ? AND day = ?", property, day),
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
        propertyId: reminded.propertyId,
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
    const databases = db.all<{ id: string }>(
      `SELECT DISTINCT database_id AS id FROM properties
       WHERE type IN ('date', 'formula') AND taken_back = 0 AND setup ->> '$.remind' IS NOT NULL`,
    );
    const kept = db.get<{ until: Moment }>("SELECT until FROM reminders_looked");
    const from = kept?.until ?? now;
    if (databases.length === 0) {
      // Whoever sets up the first one doesn't ask for what was before it.
      if (kept) db.write((tx) => tx.run("DELETE FROM reminders_looked"));
      return;
    }
    const said = db.write((tx) => {
      const day = now.slice(0, 10);
      tx.run("INSERT OR REPLACE INTO reminders_looked (only_one, until) VALUES (1, ?)", now);
      tx.run("DELETE FROM reminders_said WHERE day < ?", day);
      return databases.flatMap(({ id }) =>
        this.#dueIn(id, from, now).filter(
          // What was said is said, also where the clock was put back.
          (each) => keepSaid(tx, each),
        ),
      );
    });
    for (const each of this.#gathered(said)) this.#notify(each, now);
    this.#tell();
  }

  #dueIn(databaseId: string, from: Moment, to: Moment): DueReminder[] {
    const setup = this.#setupOf(databaseId);
    if (!setup || !mayBeDue(setup, from, to)) return [];
    return dueReminders(this.#table(databaseId, setup), from, to);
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

  /** What is said together: all of one Date for one day. */
  #gathered(due: readonly Pick<DueReminder, "property" | "page" | "day">[]): Reminded[] {
    return [...Map.groupBy(due, idOf.write)].flatMap(([id, all]): Reminded[] => {
      const { property: propertyId, day } = all[0]!;
      const rows = [...new Set(all.map(({ page }) => page))]
        .flatMap((page) => this.#row(page) ?? [])
        .toSorted((a, b) => a.position - b.position);
      const database = rows[0]?.parentId && this.#open(rows[0].parentId);
      if (!database) return [];
      return [{ id, database: named(database), propertyId, day, rows: rows.map(named) }];
    });
  }

  #notify(reminded: Reminded, now: Moment): void {
    const { id, rows, database, day } = reminded;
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
        path: `/pages/${rows.length === 1 ? rows[0]!.id : database.id}`,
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
        `SELECT property_id AS property, page_id AS page, day FROM reminders_said
         WHERE seen = 0 AND day >= ? ORDER BY day`,
        today,
      )
      .filter(this.#stillHolds());
    const now = new Map(this.#gathered(unseen).map((each) => [each.id, each]));
    const before = this.#told;
    this.#told = now;
    for (const [id, each] of now) {
      if (JSON.stringify(before.get(id)) !== JSON.stringify(each)) this.live.upserted(each);
    }
    for (const id of before.keys()) if (!now.has(id)) this.live.removed(id);
  }

  /**
   * Whether what was said of a row holds: its day is the same, and it isn't done. A Database
   * is worked out once for all that is asked, and only where a Formula gives the day.
   */
  #stillHolds() {
    const { db } = this.#options;
    const known = new Map<string, WorkedOut<DatabaseSetup> | null>();
    const workedOut = (databaseId: string) => {
      if (!known.has(databaseId)) known.set(databaseId, this.#workedOut(databaseId));
      return known.get(databaseId);
    };
    return ({ property, page, day }: Pick<DueReminder, "property" | "page" | "day">): boolean => {
      const databaseId = this.#row(page)?.parentId;
      const setup = databaseId ? setupOf(db, databaseId) : null;
      const its = setup && propertiesOf(setup).find(({ id }) => id === property);
      if (!databaseId || !its) return false;
      const values =
        its.type === "formula" ? workedOut(databaseId)?.valuesOf(page) : valuesOf(db, page);
      return values !== undefined && firstDay(values[property]) === day && !isDone(setup, values);
    };
  }
}

/** Whether it reminds of what a Formula gives. */
const isWorkedOut = ({ type, remind }: Property) => type === "formula" && remind !== undefined;
const mayRemind = ({ edit }: PageChanged) => edit.type === "setup" && edit.of === "property";
const named = ({ id, title }: Page) => ({ id, title });

/** Keeps that this is said. False when it was before. */
function keepSaid(
  tx: WriteTransaction,
  { property, page, day, reminder: { before, at } }: DueReminder,
): boolean {
  const its = [property, page, day, before, at];
  const was = tx.get(
    `SELECT 1 FROM reminders_said
     WHERE property_id = ? AND page_id = ? AND day = ? AND before = ? AND at = ?`,
    ...its,
  );
  if (was !== undefined) return false;
  tx.run(
    "INSERT INTO reminders_said (property_id, page_id, day, before, at) VALUES (?, ?, ?, ?, ?)",
    ...its,
  );
  return true;
}

/** One message is told from others by its Date and the day. */
const idOf = {
  write: ({ property, day }: Pick<DueReminder, "property" | "day">) => `${property}:${day}`,
  read: (id: string) => ({ property: id.slice(0, -11), day: id.slice(-10) }),
};
