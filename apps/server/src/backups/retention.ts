// The days backups are counted by, and which backups stay: 7 daily, 4 weekly and 12 monthly ones, by the days of the
// computer's own time zone. The weekly ones are older than the daily ones, and
// the monthly ones older than those, so 23 reach back more than a year.

import type { BackupFile } from "./backup-files.ts";

const kept = { daily: 7, weekly: 4, monthly: 12 };

/**
 * The backups to keep. Of a day, a week or a month its last one stays; of today
 * all do, so one made by hand never costs the one from before something went
 * wrong.
 */
export function backupsToKeep(backups: readonly BackupFile[], now: number): Set<BackupFile> {
  const today = dayOf(now);
  const keep = new Set(backups.filter(({ madeAt }) => dayOf(madeAt) === today));

  let older = backups.toSorted((a, b) => b.madeAt - a.madeAt);
  /** Keeps the last one of each of the newest `count` spans; `older` is what lies before them. */
  const keepLastOf = (count: number, spanOf: (at: number) => string) => {
    const spans = new Set<string>();
    older = older.filter((backup) => {
      const span = spanOf(backup.madeAt);
      if (spans.has(span)) return false;
      if (spans.size === count) return true;
      spans.add(span);
      keep.add(backup);
      return false;
    });
  };
  keepLastOf(kept.daily, dayOf);
  keepLastOf(kept.weekly, weekOf);
  keepLastOf(kept.monthly, monthOf);
  return keep;
}

export function dayOf(at: number): string {
  const date = new Date(at);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].join("-");
}

/** How many midnights lie between two times. */
export function daysBetween(from: number, to: number): number {
  const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);
  // Rounded, since a day the clocks change on has 23 or 25 hours.
  return Math.round((midnight(to) - midnight(from)) / (24 * 60 * 60_000));
}

/** Its week, by the Monday it began with. */
function weekOf(at: number): string {
  const date = new Date(at);
  const sinceMonday = (date.getDay() + 6) % 7;
  return dayOf(
    new Date(date.getFullYear(), date.getMonth(), date.getDate() - sinceMonday).getTime(),
  );
}

function monthOf(at: number): string {
  const date = new Date(at);
  return [date.getFullYear(), date.getMonth() + 1].join("-");
}
