// How a row of a calendar goes to another day: dragged there, by Alt and an arrow, a day
// aside or a week up and down as the days stand in the month, or from its "…", where any
// day can be picked. Each is one act, so one Undo takes it back. A row whose day a Formula
// gives stays where that puts it.

import type { Day, Page, Property, StoredValue } from "@loom/contract";
import { addDays, isDaySettable, type RowsByDay } from "@loom/databases";
import { useQueryClient } from "@tanstack/react-query";
import { use, useState, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { pageTitle } from "@loom/contract";
import { t } from "@loom/language";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { inView, partWithFocus } from "./at-view.ts";
import { setValue } from "./database-query.ts";
import { OnlyToRead } from "./only-to-read.ts";
import { useFocusAfter, type DragOrder } from "./use-drag-order.tsx";
import { useRowDrag } from "./use-row-drag.ts";
import { DayPanel } from "./values/date-value.tsx";

const platform = detectPlatform();

/** Marks what stands for a day, or with null for the rows without one: it can be given the focus. */
export const dayMark = (day: Day | null) => ({ "data-calendar-day": day ?? "none" });
export const markOf = (day: Day | null) => inView(`[data-calendar-day="${day ?? "none"}"]`);

/** Its "…". */
const rowMenu = "[data-row-more]";

/** What each key does, in the order a row's "…" has them. */
const steps = [
  { key: "ArrowLeft", days: -1, way: "dayEarlier" },
  { key: "ArrowRight", days: 1, way: "dayLater" },
  { key: "ArrowUp", days: -7, way: "weekEarlier" },
  { key: "ArrowDown", days: 7, way: "weekLater" },
] as const;

export interface DayMoves {
  isDragged: (id: string) => boolean;
  source: DragOrder["source"];
  /** For all that takes a row for a day, or with null for none. */
  target: (day: Day | null) => ReturnType<DragOrder["target"]> & { "data-over"?: true | undefined };
  onKeyDown: (id: string) => (event: KeyboardEvent) => void;
  /** What a Button gave this row: another day may be among it. */
  onPressed: (id: string) => (values: Record<string, StoredValue | null>) => void;
  /** For its "…". */
  items: (row: Page) => TreeMenuItem[];
  /** The panel where a day is picked, while it is open. */
  panel: ReactNode;
}

export function useDayMoves({
  on,
  byDay: { days, none },
  today,
  stay,
  letGo,
  follow,
}: {
  /** Where the days come from. */
  on: Property;
  byDay: RowsByDay<Page>;
  today: Day;
  /** The row stays in sight, though it may not fit the View there. */
  stay: (id: string) => void;
  letGo: (id: string) => void;
  /** The person sent a row to this day, so it is to show. */
  follow: (day: Day) => void;
}): DayMoves {
  const queryClient = useQueryClient();
  const onlyToRead = use(OnlyToRead);
  const isSettable = isDaySettable(on);
  const [picking, setPicking] = useState<{ row: Page; at: HTMLElement } | null>(null);
  const places = new Map<string, { row: Page; day: Day | null }>([
    ...[...days].flatMap(([day, rows]) => rows.map((row) => [row.id, { row, day }] as const)),
    ...none.map((row) => [row.id, { row, day: null }] as const),
  ]);
  const focusAfter = useFocusAfter([...places].map(([id, { day }]) => `${id}:${day}`));

  const put = async (id: string, day: Day | null) => {
    const place = places.get(id);
    if (!place || place.day === day) return;
    stay(id);
    if (!(await setValue(queryClient, place.row, on, day))) letGo(id);
  };
  /** It is shown where it goes, and has the focus there. */
  const goes = (id: string, day: Day | null, had = partWithFocus()) => {
    focusAfter(() => inView(`[data-row="${id}"]`)?.querySelector<HTMLElement>(had) ?? markOf(day));
    if (day) follow(day);
  };
  /** By a key or its menu. */
  const go = (id: string, day: Day | null, had?: string) => {
    if (places.get(id)?.day === day) return;
    goes(id, day, had);
    void put(id, day);
  };
  const drag = useRowDrag<{ day: Day | null }>((id, { day }) => void put(id, day));

  return {
    isDragged: drag.isDragged,
    source: (id) => {
      const source = drag.source(id);
      return { ...source, draggable: source.draggable && isSettable };
    },
    target: (day) => ({
      ...drag.target((id) => (places.get(id)?.day === day ? undefined : { day })),
      "data-over": (drag.aim && drag.aim.day === day) || undefined,
    }),
    onKeyDown: (id) => (event) => {
      if (onlyToRead || !isSettable || !event.altKey) return;
      if (event.target instanceof HTMLInputElement) return;
      const step = steps.find(({ key }) => key === event.key);
      if (!step) return;
      event.preventDefault();
      const day = places.get(id)?.day;
      if (day) go(id, addDays(day, step.days));
    },
    onPressed: (id) => (values) => {
      if (!(on.id in values)) return;
      const day = values[on.id] ?? null;
      if (day !== places.get(id)?.day) goes(id, day === null ? null : String(day));
    },
    items: (row) => {
      const day = places.get(row.id)?.day;
      const change: TreeMenuItem = {
        label: t("databases.view.changeDay", { property: on.name }),
        separated: true,
        withheld: isSettable ? null : t("databases.view.givenByFormula"),
        run: () =>
          setPicking({
            row,
            at: inView(`[data-row="${row.id}"]`)!.querySelector(rowMenu)!,
          }),
      };
      if (!isSettable) return [change];
      return [
        change,
        ...steps.map(({ key, days: by, way }) => ({
          label: t(`databases.view.days.${way}`),
          keys: formatChord(`Alt+${key}`, platform),
          withheld: day ? null : t("databases.view.noDayYet"),
          run: () => day && go(row.id, addDays(day, by), rowMenu),
        })),
      ];
    },
    panel: picking && (
      <DayPanel
        property={on}
        value={places.get(picking.row.id)?.day ?? null}
        today={today}
        label={t("databases.cell.of", { property: on.name, row: pageTitle(picking.row) })}
        at={picking.at}
        keep={(value) => go(picking.row.id, value === null ? null : String(value), rowMenu)}
        close={() => flushSync(() => setPicking(null))}
      />
    ),
  };
}
