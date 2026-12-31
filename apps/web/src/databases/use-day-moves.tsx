// How a row of a calendar goes to another day: dragged there, by Alt and an arrow, a day
// aside or a week up and down as the days stand in the month, or from its "…", where any
// day can be picked. Each is one act, so one Undo takes it back. A row whose day a Formula
// gives stays where that puts it. A row takes its time and its end along, and on a timeline
// the end goes elsewhere by itself with Shift, by its edge or from the "…". Where the hours
// of the days show, it goes to another time the same ways.

import {
  firstDay,
  lastDay,
  pageTitle,
  type Day,
  type Page,
  type Property,
  type RowValues,
  type StoredValue,
} from "@loom/contract";
import {
  addDays,
  atMinute,
  daysIn,
  endingAtMinute,
  endingOn,
  hasHours,
  isDaySettable,
  laterByMinutes,
  minutesAtOnce,
  movedTo,
  nearestStep,
  withoutHours,
  type RowsByDay,
  type Span,
} from "@loom/databases";
import { useQueryClient } from "@tanstack/react-query";
import {
  use,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { t } from "@loom/language";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { inView, partWithFocus } from "./at-view.ts";
import { setValues } from "./database-query.ts";
import { OnlyToRead } from "./only-to-read.ts";
import { useFocusAfter } from "./use-drag-order.tsx";
import { useRowDrag, type RowDrag } from "./use-row-drag.ts";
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

/** The same up and down for a row that stands at its hours. */
const hourSteps = [
  { key: "ArrowUp", minutes: -minutesAtOnce, way: "minutesEarlier" },
  { key: "ArrowDown", minutes: minutesAtOnce, way: "minutesLater" },
] as const;

/** A time in the hours of a day, in minutes from its start. */
export interface Moment {
  day: Day;
  minute: number;
}

export interface DayMoves {
  isDragged: (id: string) => boolean;
  /** `grabbedAt` says at which of its days a row over several was taken. */
  source: (
    id: string,
    grabbedAt?: (event: PointerEvent<HTMLElement>) => Day,
  ) => ReturnType<RowDrag<Aim>["source"]>;
  /** For the end of a row, which goes to another day by itself. */
  endSource: (id: string) => ReturnType<RowDrag<Aim>["source"]>;
  /** The same for a row at its hours, or for its end there; `grabbedAt` says at which time it was taken. */
  hourSource: (
    id: string,
    part: "all" | "end",
    grabbedAt: (event: PointerEvent<HTMLElement>) => Moment,
  ) => ReturnType<RowDrag<Aim>["source"]>;
  /** For the hours of the days. */
  hourTarget: (
    momentAt: (event: PointerEvent<HTMLElement>) => Moment,
  ) => ReturnType<RowDrag<Aim>["target"]>;
  /** What a dragged row would hold now, where it is over the hours. */
  aimedHours: string | undefined;
  /** For all that takes a row for a day, or with null for none. */
  target: (
    day: Day | null,
    /** The day right under the pointer, where something lies over this one. */
    dayUnder?: (event: PointerEvent<HTMLElement>) => Day,
  ) => ReturnType<RowDrag<Aim>["target"]> & { "data-over"?: true | undefined };
  /** The same where the hours of the days show beside it: a row from there loses its time. */
  wholeDayTarget: DayMoves["target"];
  onKeyDown: (id: string) => (event: KeyboardEvent) => void;
  /** What a Button gave this row: another day may be among it. */
  onPressed: (id: string) => (values: Record<string, StoredValue | null>) => void;
  /** For what days lie across, as `dayAt` says: a row that is dropped there gets that one. */
  targetAt: (
    dayAt: (event: PointerEvent<HTMLElement>) => Day,
  ) => ReturnType<RowDrag<Aim>["target"]>;
  /** The day a dragged row would get now. */
  aimed: Day | null | undefined;
  /** Gives a row other days, as where its bar was dragged to. */
  give: (id: string, span: Span) => void;
  /** For its "…". */
  items: (row: Page) => TreeMenuItem[];
  /** The panel where a day is picked, while it is open. */
  panel: ReactNode;
}

/** Where a drop now would have a row begin, and end. */
interface Aim {
  day: Day | null;
  to: Day | null;
  /** It is the end alone that goes there. */
  end?: true;
  /** What it would hold, where its time changes too. */
  value?: string;
}

/** What of a row is dragged. */
interface Taken {
  end: boolean;
  /** At a day so many after its first one. */
  after: number;
  /** At this time, where it stands at its hours. */
  at?: Moment;
}
const asAWhole: Taken = { end: false, after: 0 };

/** The same so many days later, or earlier. */
const laterBy = (value: string, days: number) => movedTo(value, addDays(firstDay(value)!, days));
/** What says only when something ends, with its last day there. */
const endsLater = (value: string, day: Day) =>
  laterBy(value, daysIn({ from: lastDay(value)!, to: day }) - 1);

export function useDayMoves({
  on,
  ends = null,
  valuesOf,
  byDay: { days, none },
  today,
  stay,
  letGo,
  follow,
  inHours = false,
}: {
  /** Where the days come from. */
  on: Property;
  /** What says when a row ends, where that shows: another Property, or the same one. */
  ends?: Property | null;
  valuesOf: (rowId: string) => RowValues;
  byDay: RowsByDay<Page>;
  today: Day;
  /** The row stays in sight, though it may not fit the View there. */
  stay: (id: string) => void;
  letGo: (id: string) => void;
  /** The person sent a row to this day, so it is to show. */
  follow: (day: Day) => void;
  /** Rows that have a time stand at their hours. */
  inHours?: boolean;
}): DayMoves {
  const queryClient = useQueryClient();
  const onlyToRead = use(OnlyToRead);
  const isSettable = isDaySettable(on);
  const endsSettable = ends !== null && isDaySettable(ends);
  /** Another Property that says so. */
  const until = ends && ends.id !== on.id ? ends : null;
  const [picking, setPicking] = useState<{ row: Page; at: HTMLElement; end: boolean } | null>(null);
  const places = new Map<string, { row: Page; day: Day | null }>([
    ...[...days].flatMap(([day, rows]) => rows.map((row) => [row.id, { row, day }] as const)),
    ...none.map((row) => [row.id, { row, day: null }] as const),
  ]);
  /** What a row holds there, with its time and its end. */
  const heldBy = (id: string, { id: property }: Property): string | null => {
    const held = valuesOf(id)[property];
    return typeof held === "string" ? held : null;
  };
  const focusAfter = useFocusAfter([...places.keys()].map((id) => `${id}:${heldBy(id, on)}`));
  const isAtHours = (id: string) => inHours && hasHours(heldBy(id, on));
  const set = async (id: string, property: Property, values: Record<string, string | null>) => {
    const place = places.get(id);
    if (!place) return;
    stay(id);
    const about = { property, value: values[property.id] ?? null };
    if (!(await setValues(queryClient, place.row, values, about))) letGo(id);
  };
  const put = (id: string, value: string | null) => {
    if (value !== heldBy(id, on)) void set(id, on, { [on.id]: value });
  };
  /** With its time by the clock, and as long as it is. */
  const move = (id: string, day: Day) => {
    const was = places.get(id)?.day ?? null;
    if (was === day) return;
    const end = until && endsSettable ? heldBy(id, until) : null;
    void set(id, on, {
      [on.id]: movedTo(heldBy(id, on) ?? day, day),
      ...(until && end && was
        ? { [until.id]: laterBy(end, daysIn({ from: was, to: day }) - 1) }
        : {}),
    });
  };
  const endOf = (id: string): Day | null =>
    (until && lastDay(heldBy(id, until))) ?? lastDay(heldBy(id, on));
  const putEnd = (id: string, day: Day) => {
    const held = heldBy(id, on);
    if (until) {
      const end = heldBy(id, until);
      if (lastDay(end) === day) return;
      void set(id, until, { [until.id]: end === null ? day : endsLater(end, day) });
    } else if (held !== null && lastDay(held) !== day) put(id, endingOn(held, day));
  };
  /** It is shown where it goes, and has the focus there. */
  const goes = (id: string, day: Day | null, had = partWithFocus()) => {
    drag.glides();
    focusAfter(() => inView(`[data-row="${id}"]`)?.querySelector<HTMLElement>(had) ?? markOf(day));
    if (day) follow(day);
  };
  /** By a key or its menu. */
  const go = (id: string, day: Day, had?: string) => {
    if (places.get(id)?.day === day) return;
    goes(id, day, had);
    move(id, day);
  };
  /** By a key or its menu, to another time. */
  const goByMinutes = (id: string, minutes: number, part: "all" | "end", had?: string) => {
    const value = laterByMinutes(heldBy(id, on)!, minutes, part);
    if (value === heldBy(id, on)) return;
    goes(id, firstDay(value), had);
    put(id, value);
  };
  const drag = useRowDrag<Aim>((id, { day, to, end, value }) => {
    if (value !== undefined) return put(id, value);
    if (day === null) return put(id, null);
    if (end && to) return putEnd(id, to);
    move(id, day);
  });
  const taken = useRef(asAWhole);
  const press = useRef<Event | null>(null);
  const taking = (
    { onPointerDown, ...source }: ReturnType<RowDrag<Aim>["source"]>,
    how: (event: PointerEvent<HTMLElement>) => Taken,
  ) => ({
    ...source,
    ...(onPointerDown && {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        // Its end is in the row, which hears of a press there after it.
        if (press.current !== event.nativeEvent) taken.current = how(event);
        press.current = event.nativeEvent;
        onPointerDown(event);
      },
    }),
  });
  const aimAt = (id: string, day: Day | null): Aim | undefined => {
    const was = places.get(id)?.day ?? null;
    if (day === null) return was === null ? undefined : { day, to: null };
    const last = endOf(id);
    if (taken.current.end && was) {
      const to = day < was ? was : day;
      return to === last ? undefined : { day: was, to, end: true };
    }
    const next = addDays(day, -taken.current.after);
    if (was === next) return undefined;
    return {
      day: next,
      to: was && last ? addDays(next, daysIn({ from: was, to: last }) - 1) : next,
    };
  };
  const aimAtTime = (id: string, { day, minute }: Moment): Aim | undefined => {
    const { end, at } = taken.current;
    const held = heldBy(id, on);
    if (!isSettable || (end && !at)) return undefined;
    const by = at && (daysIn({ from: at.day, to: day }) - 1) * 24 * 60 + minute - at.minute;
    const value =
      held === null || by === undefined
        ? atMinute(held, day, nearestStep(minute))
        : end
          ? endingAtMinute(held, at!.day, nearestStep(minute))
          : laterByMinutes(held, nearestStep(by), "all");
    if (value === held) return undefined;
    return { day: firstDay(value), to: lastDay(value), value };
  };
  const aimAtWholeDay = (id: string, day: Day): Aim | undefined => {
    if (!taken.current.at) return aimAt(id, day);
    if (taken.current.end) return undefined;
    return { day, to: day, value: withoutHours(heldBy(id, on)!, day) };
  };
  const aimedHours = hasHours(drag.aim?.value) ? drag.aim?.value : undefined;
  const isOver = (day: Day | null) => {
    if (!drag.aim || aimedHours !== undefined) return false;
    const { day: from, to } = drag.aim;
    return day === null || from === null || to === null ? day === from : day >= from && day <= to;
  };

  const picked = (picking?.end && until) || on;

  return {
    isDragged: drag.isDragged,
    source: (id, grabbedAt) => {
      if (!isSettable) return drag.place(id);
      return taking(drag.source(id), (event) => {
        const was = places.get(id)?.day;
        const after = was && grabbedAt ? daysIn({ from: was, to: grabbedAt(event) }) - 1 : 0;
        return { end: false, after };
      });
    },
    endSource: (id) => {
      // It is dragged by itself: the row is drawn out to where it is let go.
      const itself = drag.place(`${id} end`);
      if (!endsSettable) return itself;
      return { ...taking(drag.source(id), () => ({ end: true, after: 0 })), ...itself };
    },
    hourSource: (id, part, grabbedAt) => {
      const itself = part === "end" ? drag.place(`${id} end`) : drag.place(id);
      if (!isSettable) return itself;
      const how = (event: PointerEvent<HTMLElement>) => ({
        end: part === "end",
        after: 0,
        at: grabbedAt(event),
      });
      return { ...taking(drag.source(id), how), ...itself };
    },
    hourTarget: (momentAt) => drag.target((id, event) => aimAtTime(id, momentAt(event))),
    aimedHours,
    wholeDayTarget: (day, dayUnder) => ({
      ...drag.target((id, event) => {
        const under = dayUnder ? dayUnder(event) : day;
        return under === null ? aimAt(id, null) : aimAtWholeDay(id, under);
      }),
      "data-over": isOver(day) || undefined,
    }),
    target: (day, dayUnder) => ({
      ...drag.target((id, event) => aimAt(id, dayUnder ? dayUnder(event) : day)),
      "data-over": isOver(day) || undefined,
    }),
    targetAt: (dayAt) =>
      drag.target((id, event) => (isSettable ? aimAt(id, dayAt(event)) : undefined)),
    aimed: drag.aim?.day,
    give: (id, { from, to }) => {
      if (places.get(id)?.day === from) return putEnd(id, to);
      const held = heldBy(id, on);
      if (held === null) return;
      const moved = movedTo(held, from);
      const end = until && heldBy(id, until);
      // Its other end stays, wherever that is kept.
      const isOwn = end === null && (!until || firstDay(held) !== lastDay(held));
      void set(id, on, {
        [on.id]: isOwn ? endingOn(moved, to) : moved,
        ...(until && end !== null && endsSettable ? { [until.id]: endsLater(end, to) } : {}),
      });
    },
    onKeyDown: (id) => (event) => {
      if (onlyToRead || !event.altKey) return;
      if (event.target instanceof HTMLInputElement) return;
      const byMinutes = isAtHours(id) && hourSteps.find(({ key }) => key === event.key);
      if (byMinutes) {
        if (!isSettable) return;
        event.preventDefault();
        return goByMinutes(id, byMinutes.minutes, event.shiftKey ? "end" : "all");
      }
      const step = steps.find(({ key }) => key === event.key);
      if (!step) return;
      const day = places.get(id)?.day;
      if (event.shiftKey && ends) {
        if (!endsSettable || !day) return;
        event.preventDefault();
        const next = addDays(endOf(id) ?? day, step.days);
        return putEnd(id, next < day ? day : next);
      }
      if (!isSettable) return;
      event.preventDefault();
      if (day) go(id, addDays(day, step.days));
    },
    onPressed: (id) => (values) => {
      if (!(on.id in values)) return;
      const day = firstDay(values[on.id]);
      if (day !== places.get(id)?.day) goes(id, day);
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
        ...(until ? [change(until, true, endsSettable)] : []),
      ];
      if (!isSettable) return changes;
      const byMinutes = isAtHours(row.id) ? hourSteps : [];
      return [
        ...changes,
        ...byMinutes.map(({ key, minutes, way }) => ({
          label: t(`databases.view.days.${way}`, { count: minutesAtOnce }),
          keys: formatChord(`Alt+${key}`, platform),
          run: () => goByMinutes(row.id, minutes, "all", rowMenu),
        })),
        ...steps.map(({ key, days: by, way }) => ({
          label: t(`databases.view.days.${way}`),
          // These keys go by the hours there.
          ...(byMinutes.some((each) => each.key === key)
            ? {}
            : { keys: formatChord(`Alt+${key}`, platform) }),
          withheld: day ? null : t("databases.view.noDayYet"),
          run: () => day && go(row.id, addDays(day, by), rowMenu),
        })),
      ];
    },
    panel: picking && (
      <DayPanel
        property={picked}
        value={heldBy(picking.row.id, picked)}
        today={today}
        label={t("databases.cell.of", { property: picked.name, row: pageTitle(picking.row) })}
        at={picking.at}
        keep={(given) => {
          const { id } = picking.row;
          const value = given === null ? null : String(given);
          if (value === heldBy(id, picked)) return;
          if (picking.end) return void set(id, picked, { [picked.id]: value });
          const day = firstDay(value);
          if (day !== places.get(id)?.day) goes(id, day, rowMenu);
          put(id, value);
        }}
        close={() => flushSync(() => setPicking(null))}
      />
    ),
  };
}
