// When Loom says that a row's day is near, and what it says. What time it is, and what was
// said before, is the caller's to know.

import {
  pageTitle,
  spanOf,
  type DateSpan,
  type DatabaseSetup,
  type Day,
  type Property,
  type Reminded,
  type Reminder,
  type RowValues,
  type ValuesOfRow,
} from "@loom/contract";
import { t } from "@loom/language";
import { clockInWords, minutesLater } from "./dates.ts";
import { addDays, dayInWords } from "./days.ts";
import { optionsOf, statusOf } from "./options.ts";
import { propertiesOf } from "./properties.ts";
import { plansDays } from "./values.ts";

/** A day and a time by the clock where Loom runs, such as "2027-01-05T09:00": the later, the greater. */
export type Moment = string;

const dayAt = (moment: Moment): Day => moment.slice(0, 10);
/** When it is said for a Date; null for minutes before one that has no time. */
function momentOf({ from, at }: DateSpan, reminder: Reminder): Moment | null {
  if (!("minutes" in reminder)) return `${addDays(from, -reminder.before)}T${reminder.at}`;
  return at === undefined ? null : minutesLater(from, at, -reminder.minutes);
}

/** The moments a value is reminded of at, by its Property and by itself. */
export const momentsOf = (property: Pick<Property, "remind">, value: unknown): Moment[] => {
  const span = spanOf(value);
  if (!span) return [];
  return remindersOf(property, span).flatMap((each) => momentOf(span, each) ?? []);
};

/** All that is said for a Date: what its Property says for each, and what it has of its own. */
const remindersOf = (
  { remind = [] }: Pick<Property, "remind">,
  { remind: own }: DateSpan,
): readonly Reminder[] => (own ? [...remind, own] : remind);

/** What is offered first. */
export const usualReminders: readonly Reminder[] = [
  { before: 0, at: "09:00" },
  { before: 1, at: "18:00" },
  { before: 1, at: "09:00" },
  { before: 2, at: "09:00" },
  { before: 7, at: "09:00" },
];

/** The same for a Date with a time, which it is counted back from. */
export const usualMinutes: readonly number[] = [0, 5, 10, 15, 30, 60, 120];

/** Whether two are one and the same. */
export const sameReminder = (one: Reminder, other: Reminder): boolean =>
  "minutes" in one
    ? "minutes" in other && one.minutes === other.minutes
    : !("minutes" in other) && one.before === other.before && one.at === other.at;

/** Each once. They stay in the order they were given, so none moves under the person's hand. */
export const tidyReminders = (reminders: readonly Reminder[]): Reminder[] =>
  reminders.filter(
    (one, index) => reminders.findIndex((each) => sameReminder(each, one)) === index,
  );

/**
 * Whether a reminder that a Property has for a time of day can be due after `from` until
 * `to`, whatever the rows hold. What counts back from a Date's own time, and a reminder of its
 * own, only the row knows: `rowsWithTimes` has those.
 */
export function mayBeDue(
  setup: Pick<DatabaseSetup, "properties">,
  from: Moment,
  to: Moment,
): boolean {
  const [first, last] = [dayAt(from), dayAt(to)];
  const isInOne = (at: string) =>
    addDays(first, 1) < last ||
    [first, last].some((day) => `${day}T${at}` > from && `${day}T${at}` <= to);
  return propertiesOf(setup).some(({ remind = [] }) =>
    remind.some((each) => !("minutes" in each) && isInOne(each.at)),
  );
}

/** When a value was last due after `from` and until `to`; null where it wasn't, or its day is over. */
export function dueAt(
  property: Pick<Property, "remind">,
  value: unknown,
  from: Moment,
  to: Moment,
): Moment | null {
  const span = spanOf(value);
  if (!span || span.from < dayAt(to)) return null;
  const due = momentsOf(property, value).filter((each) => each > from && each <= to);
  return due.toSorted().at(-1) ?? null;
}

export interface DueReminder {
  property: string;
  page: string;
  day: Day;
  /** Its time on that day, if it has one. */
  at: string | undefined;
  /** When it is said. */
  moment: Moment;
}

/** Whether a row of a Database with a Status counts as done. */
export function isDone(setup: Pick<DatabaseSetup, "properties">, values: RowValues): boolean {
  const status = statusOf(setup);
  if (!status) return false;
  return optionsOf(status).some(({ id, part }) => id === values[status.id] && part === "done");
}

/**
 * What became due after `from` and until `to`: a row's day once for each Date, by the last
 * of its reminders. Nothing for a day that is over, or for a row that is done. For what
 * Formulas give, take a Database that is worked out (`workedOut`).
 */
export function dueReminders(
  { setup, rows }: { setup: Pick<DatabaseSetup, "properties">; rows: readonly ValuesOfRow[] },
  from: Moment,
  to: Moment,
): DueReminder[] {
  return propertiesOf(setup).flatMap((property) => {
    if (!plansDays(property)) return [];
    return rows.flatMap(({ page, values }): DueReminder[] => {
      const moment = dueAt(property, values[property.id], from, to);
      if (moment === null || isDone(setup, values)) return [];
      const span = spanOf(values[property.id])!;
      return [{ property: property.id, page, day: span.from, at: span.at, moment }];
    });
  });
}

/** What becomes due in one minute. */
export interface ComingReminders {
  moment: Moment;
  due: DueReminder[];
}

/** What becomes due after a moment and through a day while the rows stay as they are, by the same rule. */
export function comingReminders(
  table: Parameters<typeof dueReminders>[0],
  after: Moment,
  until: Day,
): ComingReminders[] {
  const dates = propertiesOf(table.setup).filter(plansDays);
  // Most rows have nothing to say at any one minute, and there are many of both.
  const rowsBy = new Map<Moment, Set<ValuesOfRow>>();
  for (const row of table.rows) {
    for (const property of dates) {
      for (const moment of momentsOf(property, row.values[property.id])) {
        if (moment <= after || dayAt(moment) > until) continue;
        rowsBy.set(moment, (rowsBy.get(moment) ?? new Set()).add(row));
      }
    }
  }
  let from = after;
  return [...rowsBy.keys()].toSorted().flatMap((moment) => {
    const due = dueReminders({ ...table, rows: [...rowsBy.get(moment)!] }, from, moment);
    from = moment;
    return due.length > 0 ? [{ moment, due }] : [];
  });
}

const namedAtMost = 5;

/** "Tomorrow: Return the books", "Today, 14:30: Dentist", or "3 for tomorrow" over the titles. */
export function remindedInWords(
  { rows, day, in: place }: Pick<Reminded, "rows" | "day" | "in">,
  today: Day,
): { title: string; body: string } {
  const words = dayInWords(day, today);
  if (rows.length === 1) {
    const [{ at }] = rows as [Reminded["rows"][number]];
    const when = at === undefined ? words : t("days.at", { day: words, time: clockInWords(at) });
    return {
      title: t("databases.reminders.one", { day: when, title: pageTitle(rows[0]!) }),
      body: pageTitle(place),
    };
  }
  const many = rows.length;
  const more = rows.length - namedAtMost;
  const named = rows
    .slice(0, namedAtMost)
    .map((row) => `${row.at === undefined ? "" : `${clockInWords(row.at)} `}${pageTitle(row)}`);
  return {
    title:
      day === today
        ? t("databases.reminders.forToday", { many })
        : day === addDays(today, 1)
          ? t("databases.reminders.forTomorrow", { many })
          : t("databases.reminders.forDay", { many, day: words }),
    body: [...named, ...(more > 0 ? [t("databases.reminders.andMore", { many: more })] : [])].join(
      ", ",
    ),
  };
}
