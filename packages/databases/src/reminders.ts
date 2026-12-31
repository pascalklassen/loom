// When Loom says that a row's day is near, and what it says. What time it is, and what was
// said before, is the caller's to know.

import {
  firstDay,
  pageTitle,
  type DatabaseSetup,
  type Day,
  type Reminded,
  type Reminder,
  type RowValues,
  type ValuesOfRow,
} from "@loom/contract";
import { t, listed } from "@loom/language";
import { addDays, dayInWords } from "./days.ts";
import { optionsOf, statusOf } from "./options.ts";
import { propertiesOf } from "./properties.ts";
import { givesDays } from "./values.ts";

/** A day and a time by the clock where Loom runs, such as "2027-01-05T09:00": the later, the greater. */
export type Moment = string;

const dayAt = (moment: Moment): Day => moment.slice(0, 10);
const momentOf = (day: Day, { before, at }: Reminder): Moment => `${addDays(day, -before)}T${at}`;

/** What is offered first. */
export const usualReminders: readonly Reminder[] = [
  { before: 0, at: "09:00" },
  { before: 1, at: "18:00" },
  { before: 1, at: "09:00" },
  { before: 2, at: "09:00" },
  { before: 7, at: "09:00" },
];

/** Each once. They stay in the order they were given, so none moves under the person's hand. */
export const tidyReminders = (reminders: readonly Reminder[]): Reminder[] =>
  reminders.filter(
    (one, index) =>
      reminders.findIndex(({ before, at }) => before === one.before && at === one.at) === index,
  );

/** As they come, the earliest first. */
const asTheyCome = (reminders: readonly Reminder[]): Reminder[] =>
  reminders.toSorted((a, b) => b.before - a.before || (a.at < b.at ? -1 : 1));

/** "on the day", "the day before", "3 days before", "a week before". */
function beforeWithin(before: number): string {
  if (before === 0) return t("databases.reminders.onDay");
  if (before === 1) return t("databases.reminders.dayBefore");
  if (before === 7) return t("databases.reminders.weekBefore");
  return before % 7 === 0
    ? t("databases.reminders.weeksBefore", { many: before / 7 })
    : t("databases.reminders.daysBefore", { many: before });
}

/** The same by itself: "On the day". */
export function beforeInWords(before: number): string {
  const words = beforeWithin(before);
  return `${words[0]!.toUpperCase()}${words.slice(1)}`;
}

/** "a week before at 09:00 and on the day at 09:00" */
export const remindersInWords = (reminders: readonly Reminder[]): string =>
  listed(
    asTheyCome(reminders).map(({ before, at }) =>
      t("databases.reminders.at", { when: beforeWithin(before), time: at }),
    ),
  );

/** Whether anything here can be due after `from` until `to`, whatever the rows hold. */
export function mayBeDue(
  setup: Pick<DatabaseSetup, "properties">,
  from: Moment,
  to: Moment,
): boolean {
  const [first, last] = [dayAt(from), dayAt(to)];
  const isInOne = (at: string) =>
    addDays(first, 1) < last ||
    [first, last].some((day) => `${day}T${at}` > from && `${day}T${at}` <= to);
  return propertiesOf(setup).some(({ remind = [] }) => remind.some(({ at }) => isInOne(at)));
}

export interface DueReminder {
  property: string;
  page: string;
  day: Day;
  reminder: Reminder;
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
    if (!property.remind || !givesDays(property)) return [];
    const last = asTheyCome(property.remind).toReversed();
    return rows.flatMap(({ page, values }): DueReminder[] => {
      const day = firstDay(values[property.id]);
      if (day === null || day < dayAt(to) || isDone(setup, values)) return [];
      const reminder = last.find((each) => {
        const moment = momentOf(day, each);
        return moment > from && moment <= to;
      });
      return reminder ? [{ property: property.id, page, day, reminder }] : [];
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
  const dates = propertiesOf(table.setup).filter(({ remind = [] }) => remind.length > 0);
  const reminders = dates.flatMap(({ remind = [] }) => remind);
  const times = [...new Set(reminders.map(({ at }) => at))].toSorted();
  if (times.length === 0) return [];
  // Most rows have nothing to say at any one minute, and there are many of both.
  const rowsBy = new Map<string, Set<ValuesOfRow>>();
  for (const row of table.rows) {
    for (const { id } of dates) {
      const day = firstDay(row.values[id]);
      if (day === null) continue;
      const those = rowsBy.get(day) ?? new Set();
      rowsBy.set(day, those.add(row));
    }
  }
  const coming: ComingReminders[] = [];
  let from = after;
  for (let day = dayAt(after); day <= until; day = addDays(day, 1)) {
    for (const at of times) {
      const moment = `${day}T${at}`;
      if (moment <= after) continue;
      const days = new Set(
        reminders.filter((each) => each.at === at).map(({ before }) => addDays(day, before)),
      );
      const rows = new Set([...days].flatMap((each) => [...(rowsBy.get(each) ?? [])]));
      const due = dueReminders({ ...table, rows: [...rows] }, from, moment);
      if (due.length > 0) coming.push({ moment, due });
      from = moment;
    }
  }
  return coming;
}

const namedAtMost = 5;

/** "Tomorrow: Return the books", or "3 for tomorrow" over the titles. */
export function remindedInWords(
  { rows, day, database }: Pick<Reminded, "rows" | "day" | "database">,
  today: Day,
): { title: string; body: string } {
  const words = dayInWords(day, today);
  if (rows.length === 1) {
    return {
      title: t("databases.reminders.one", { day: words, title: pageTitle(rows[0]!) }),
      body: pageTitle(database),
    };
  }
  const many = rows.length;
  const more = rows.length - namedAtMost;
  const named = rows.slice(0, namedAtMost).map(pageTitle);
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
