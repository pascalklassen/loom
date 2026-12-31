// What a repeat for each row of another Database asks besides: which one, what there says
// when it begins and ends, and what each row takes over from it.

import {
  pageTitle,
  rowsIn,
  type DatabaseSetup,
  type Day,
  type Property,
  type Repeat,
  type RowValues,
} from "@loom/contract";
import {
  addDays,
  eachIn,
  eachOf,
  plansDays,
  nextDays,
  plannedDays,
  propertiesOf,
  repeatFor,
  sameNamed,
  type Gives,
  type NamedDatabase,
} from "@loom/databases";
import { t } from "@loom/language";
import { Checkbox } from "@loom/ui/components/checkbox";
import type { ReactNode } from "react";
import { useDatabase, useOtherDatabases } from "../databases/database-query.ts";
import { Picker } from "../databases/picker.tsx";
import { usePages } from "../pages/pages-query.ts";

/** The Database whose rows a repeat is for, with what each of them holds. */
export interface There {
  name: string;
  properties: readonly (Property & Gives)[];
  rows: RowValues[];
}

/** Null for a repeat of its own or once that Database is gone, and undefined until that Database is known. */
export function useThere(
  databaseId: string,
  setup: DatabaseSetup,
  repeat: Pick<Repeat, "each">,
): There | null | undefined {
  const id = eachIn(setup, repeat);
  // Its own is open already.
  const known = useDatabase(id ?? databaseId);
  const pages = usePages();
  const page = pages?.find((each) => each.id === id);
  if (id === undefined || (pages && !page)) return null;
  if (!known || !pages || !page) return undefined;
  return {
    name: pageTitle(page),
    properties: known.setup.properties,
    rows: rowsIn(pages, page).map((row) => known.valuesOf(row.id)),
  };
}

/** What a Database has to repeat for: the Databases its Properties link to, without those in the Trash. */
export function useLinked(databaseId: string, setup: DatabaseSetup) {
  const others = useOtherDatabases(databaseId) ?? [];
  return propertiesOf(setup).flatMap((by) => {
    const there =
      by.linksTo === databaseId
        ? { properties: setup.properties }
        : others.find(({ id, deleted }) => id === by.linksTo && !deleted);
    return by.type === "pages" && there ? [{ by, there }] : [];
  });
}
type Linked = ReturnType<typeof useLinked>;

/** What one begins as: from the first Date there, and with all that has the same name. */
function newEach(
  setup: DatabaseSetup,
  { by, there }: Linked[number],
  date: string | undefined,
): NonNullable<Repeat["each"]> {
  const begins = there.properties.find(({ type, deleted }) => type === "date" && !deleted);
  const each = { by: by.id, ...(begins ? { begins: begins.id } : {}) };
  const takes = sameNamed(setup, there, { each, ...(date === undefined ? {} : { date }) });
  return { ...each, takes: takes.map(({ to, from }) => ({ property: to.id, from: from.id })) };
}

/** One row a day, or one for each row that a Property links to. */
export function ForEach({
  linked,
  setup,
  repeat: { each, date },
  give,
}: {
  linked: Linked;
  setup: DatabaseSetup;
  repeat: Repeat;
  give: (each: Repeat["each"]) => void;
}) {
  return (
    <Picker<string | null>
      label={t("repeats.panel.whatItMakes")}
      size="default"
      now={each?.by ?? null}
      words={
        each && !linked.some(({ by }) => by.id === each.by) ? t("repeats.panel.forGone") : undefined
      }
      choices={[
        { id: null, name: t("repeats.panel.oneRow") },
        ...linked.map(({ by }) => ({
          id: by.id,
          name: t("repeats.panel.forEach", { by: by.name }),
        })),
      ]}
      onPick={(id) => {
        const its = linked.find(({ by }) => by.id === id);
        give(its && newEach(setup, its, date));
      }}
    />
  );
}

/** Which day there says when it begins or ends, with the button for one day beside it while none does. */
export function DayThere({
  label,
  all,
  there,
  now,
  onPick,
  children,
}: {
  label: string;
  /** What it says while no Property does. */
  all: string;
  there: There;
  now: string | undefined;
  onPick: (id: string | undefined) => void;
  children: ReactNode;
}) {
  const days = there.properties.filter((each) => !each.deleted && plansDays(each));
  if (days.length === 0) return children;
  const picked = days.some(({ id }) => id === now) ? now! : null;
  return (
    <>
      <Picker<string | null>
        label={label}
        size="default"
        now={picked}
        choices={[
          { id: null, name: all },
          ...days.map(({ id, name }) => ({ id, name: t("repeats.panel.its", { property: name }) })),
        ]}
        onPick={(id) => onPick(id ?? undefined)}
      />
      {picked === null && children}
    </>
  );
}

/** What each row takes over: what has the same name there, and what Claude paired besides. */
export function TakesOver({
  setup,
  there,
  repeat,
  give,
}: {
  setup: DatabaseSetup;
  there: There;
  repeat: Repeat;
  give: (takes: NonNullable<NonNullable<Repeat["each"]>["takes"]>) => void;
}) {
  const its = eachOf(setup, { each: repeat.each }, there);
  const now = "trouble" in its ? [] : its.takes;
  const others = sameNamed(setup, there, repeat).filter(({ to }) =>
    now.every((each) => each.to.id !== to.id),
  );
  const all = [...now, ...others].toSorted((a, b) => a.to.position - b.to.position);
  if (all.length === 0) return null;
  const asKept = (pairs: typeof now) =>
    pairs.map(({ to, from }) => ({ property: to.id, from: from.id }));
  return (
    <div
      role="group"
      aria-label={t("repeats.panel.takesOver")}
      className="flex items-start gap-2 px-1"
    >
      <span className="flex min-h-row w-20 shrink-0 items-center text-muted-foreground">
        {t("repeats.panel.takesOver")}
      </span>
      <div className="flex min-h-row min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1">
        {all.map((pair) => (
          <Checkbox
            key={pair.to.id}
            checked={now.includes(pair)}
            onCheckedChange={(on) =>
              give(asKept(all.filter((each) => (each === pair ? on : now.includes(each)))))
            }
          >
            {pair.to.name === pair.from.name
              ? pair.to.name
              : t("repeats.panel.pair", { to: pair.to.name, from: pair.from.name })}
          </Checkbox>
        ))}
      </div>
    </div>
  );
}

/** The next days of all it is for, and how many rows are there at once. */
export function daysForEach(
  repeat: Repeat,
  { rows }: Pick<There, "rows">,
  today: Day,
): { next: Day[]; atOnce: number; begun: number } {
  const all = rows.flatMap((held) => repeatFor(repeat, held) ?? []);
  const next = new Set(all.flatMap((each) => nextDays(each, today, 3)));
  const until = addDays(today, repeat.ahead);
  return {
    next: [...next].toSorted().slice(0, 3),
    atOnce: all.reduce((sum, each) => sum + plannedDays(each, today, until).length, 0),
    begun: all.filter((each) => nextDays(each, today, 1).length > 0).length,
  };
}

/** What a Database another one links to is made of, by what is known of every one, for words. */
export const thereIn = (
  setup: DatabaseSetup,
  repeat: Pick<Repeat, "each">,
  all: readonly NamedDatabase[] | undefined,
): Pick<DatabaseSetup, "properties"> | undefined => {
  const id = eachIn(setup, repeat);
  return all?.find((each) => each.id === id);
};
