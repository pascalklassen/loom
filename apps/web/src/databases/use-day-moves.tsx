// How a row of a calendar goes to another day: dragged there, by Alt and an arrow, a day
// aside or a week up and down as the days stand in the month, or from its "…", where any
// day can be picked. Each is one act, so one Undo takes it back. A row whose day a Formula
// gives stays where that puts it. A row of a timeline that has an end takes it along, and the
// end goes elsewhere by itself with Shift, by its edge or from the "…".

import type { Day, Page, Property, StoredValue } from "@loom/contract";
import { addDays, daysIn, isDaySettable, type RowsByDay, type Span } from "@loom/databases";
import { useQueryClient } from "@tanstack/react-query";
import { use, useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { pageTitle } from "@loom/contract";
import { t } from "@loom/language";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { inView, partWithFocus } from "./at-view.ts";
import { setValues } from "./database-query.ts";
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
  /** For what days lie across, as `dayAt` says: a row that is dropped there gets that one. */
  targetAt: (dayAt: (event: DragEvent) => Day) => ReturnType<DragOrder["target"]>;
  /** The day a dragged row would get now. */
  aimed: Day | null | undefined;
  /** Gives a row other days, as where its bar was dragged to. */
  give: (id: string, span: Span) => void;
  /** For its "…". */
  items: (row: Page) => TreeMenuItem[];
  /** The panel where a day is picked, while it is open. */
  panel: ReactNode;
}

export function useDayMoves({
  on,
  ends = null,
  byDay: { days, none },
  today,
  stay,
  letGo,
  follow,
}: {
  /** Where the days come from. */
  on: Property;
  /** What says when a row ends, and when each does, if any. */
  ends?: { on: Property; of: (rowId: string) => Day | null } | null;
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
  const endsSettable = ends !== null && isDaySettable(ends.on);
  const [picking, setPicking] = useState<{ row: Page; at: HTMLElement; end: boolean } | null>(null);
  const places = new Map<string, { row: Page; day: Day | null }>([
    ...[...days].flatMap(([day, rows]) => rows.map((row) => [row.id, { row, day }] as const)),
    ...none.map((row) => [row.id, { row, day: null }] as const),
  ]);
  const focusAfter = useFocusAfter([...places].map(([id, { day }]) => `${id}:${day}`));

  const set = async (id: string, property: Property, values: Record<string, Day | null>) => {
    const place = places.get(id);
    if (!place) return;
    stay(id);
    const about = { property, value: values[property.id] ?? null };
    if (!(await setValues(queryClient, place.row, values, about))) letGo(id);
  };
  const put = (id: string, day: Day | null, isMoved = false) => {
    const was = places.get(id)?.day ?? null;
    if (was === day) return;
    const end = isMoved && endsSettable ? ends.of(id) : null;
    void set(id, on, {
      [on.id]: day,
      ...(end && was && day
        ? { [ends!.on.id]: addDays(day, daysIn({ from: was, to: end }) - 1) }
        : {}),
    });
  };
  const putEnd = (id: string, day: Day | null) => {
    if (ends && ends.of(id) !== day) void set(id, ends.on, { [ends.on.id]: day });
  };
  /** It is shown where it goes, and has the focus there. */
  const goes = (id: string, day: Day | null, had = partWithFocus()) => {
    focusAfter(() => inView(`[data-row="${id}"]`)?.querySelector<HTMLElement>(had) ?? markOf(day));
    if (day) follow(day);
  };
  /** By a key or its menu. */
  const go = (id: string, day: Day | null, had?: string, isMoved = false) => {
    if (places.get(id)?.day === day) return;
    goes(id, day, had);
    put(id, day, isMoved);
  };
  const drag = useRowDrag<{ day: Day | null }>((id, { day }) => put(id, day, true));

  const picked = picking?.end && ends ? ends.on : on;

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
    targetAt: (dayAt) =>
      drag.target((id, event) => {
        const day = dayAt(event);
        return !isSettable || places.get(id)?.day === day ? undefined : { day };
      }),
    aimed: drag.aim?.day,
    give: (id, { from, to }) => {
      const day = places.get(id)?.day;
      const isEnd = day === from;
      if (isEnd) return putEnd(id, to);
      const end = endsSettable && ends.of(id) !== null ? { [ends.on.id]: to } : {};
      void set(id, on, { [on.id]: from, ...end });
    },
    onKeyDown: (id) => (event) => {
      if (onlyToRead || !event.altKey) return;
      if (event.target instanceof HTMLInputElement) return;
      const step = steps.find(({ key }) => key === event.key);
      if (!step) return;
      const day = places.get(id)?.day;
      if (event.shiftKey && ends) {
        if (!endsSettable || !day) return;
        event.preventDefault();
        const next = addDays(ends.of(id) ?? day, step.days);
        return putEnd(id, next < day ? day : next);
      }
      if (!isSettable) return;
      event.preventDefault();
      if (day) go(id, addDays(day, step.days), undefined, true);
    },
    onPressed: (id) => (values) => {
      if (!(on.id in values)) return;
      const day = values[on.id] ?? null;
      if (day !== places.get(id)?.day) goes(id, day === null ? null : String(day));
    },
    items: (row) => {
      const day = places.get(row.id)?.day;
      const change = ({ name }: Property, end: boolean, settable: boolean): TreeMenuItem => ({
        label: t("databases.view.changeDay", { property: name }),
        separated: !end,
        withheld: settable ? null : t("databases.view.givenByFormula"),
        run: () =>
          setPicking({
            row,
            end,
            at: inView(`[data-row="${row.id}"]`)!.querySelector(rowMenu)!,
          }),
      });
      const changes = [
        change(on, false, isSettable),
        ...(ends ? [change(ends.on, true, endsSettable)] : []),
      ];
      if (!isSettable) return changes;
      return [
        ...changes,
        ...steps.map(({ key, days: by, way }) => ({
          label: t(`databases.view.days.${way}`),
          keys: formatChord(`Alt+${key}`, platform),
          withheld: day ? null : t("databases.view.noDayYet"),
          run: () => day && go(row.id, addDays(day, by), rowMenu, true),
        })),
      ];
    },
    panel: picking && (
      <DayPanel
        property={picked}
        value={(picking.end ? ends?.of(picking.row.id) : places.get(picking.row.id)?.day) ?? null}
        today={today}
        label={t("databases.cell.of", { property: picked.name, row: pageTitle(picking.row) })}
        at={picking.at}
        keep={(value) => {
          const day = value === null ? null : String(value);
          if (picking.end) putEnd(picking.row.id, day);
          else go(picking.row.id, day, rowMenu);
        }}
        close={() => flushSync(() => setPicking(null))}
      />
    ),
  };
}
