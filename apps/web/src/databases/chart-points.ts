// What the drawings of a chart have in common: the colours of its series, and how the
// arrow keys go from one of its bars or points to the next. All of them together are one
// stop for Tab.

import type { Page } from "@loom/contract";
import { type Chart, type ChartPlace } from "@loom/databases";
import { useState, type KeyboardEvent } from "react";

/** In the order that keeps them apart (docs/STYLEGUIDE.md, Colour). */
export const seriesColours = [
  { fill: "fill-chart-1", soft: "fill-chart-1/10", stroke: "stroke-chart-1", bg: "bg-chart-1" },
  { fill: "fill-chart-2", soft: "fill-chart-2/10", stroke: "stroke-chart-2", bg: "bg-chart-2" },
  { fill: "fill-chart-3", soft: "fill-chart-3/10", stroke: "stroke-chart-3", bg: "bg-chart-3" },
  { fill: "fill-chart-4", soft: "fill-chart-4/10", stroke: "stroke-chart-4", bg: "bg-chart-4" },
] as const;

/** One bar or point: of which place, and of which of its series. */
export interface PointAt {
  place: number;
  series: number;
}
const isSame = (a: PointAt | null, b: PointAt | null) =>
  a?.place === b?.place && a?.series === b?.series;

export interface DrawnChart {
  chart: Chart<Page>;
  /** Shows the rows one is made of. */
  open: (at: HTMLElement, place: ChartPlace<Page>, series: number) => void;
}

/** Whether something is there to go to: a gap in a line is nothing. */
const isThere = ({ places }: Chart<Page>, { place, series }: PointAt): boolean =>
  (places[place]?.points[series]?.words ?? "") !== "";

/** Where a key leads: along a chart, or `down` a list of bars. The same place where there is nothing further. */
export function pointAfter(
  chart: Chart<Page>,
  from: PointAt,
  key: string,
  { down = false }: { down?: boolean } = {},
): PointAt | null {
  const all = chart.places.flatMap((_, place) =>
    chart.series.flatMap((_total, series) =>
      isThere(chart, { place, series }) ? [{ place, series }] : [],
    ),
  );
  if (key === "Home") return all[0] ?? null;
  if (key === "End") return all.at(-1) ?? null;
  const [isOn, isBack] = [
    key === "ArrowRight" || (down && key === "ArrowDown"),
    key === "ArrowLeft" || (down && key === "ArrowUp"),
  ];
  if (isOn || isBack) {
    const line = down ? all : all.filter(({ series }) => series === from.series);
    const at = line.findIndex((each) => isSame(each, from));
    return line[at + (isOn ? 1 : -1)] ?? from;
  }
  if (down || (key !== "ArrowDown" && key !== "ArrowUp")) return null;
  const beside = all.filter(({ place }) => place === from.place);
  const at = beside.findIndex((each) => isSame(each, from));
  return beside[at + (key === "ArrowDown" ? 1 : -1)] ?? from;
}

/** What each bar or point has for the keyboard, and which one the person is at. */
export function usePoints({ chart, open }: DrawnChart, { down = false }: { down?: boolean } = {}) {
  const [stop, setStop] = useState<PointAt | null>(null);
  const [active, setActive] = useState<PointAt | null>(null);
  const first = pointAfter(chart, { place: 0, series: 0 }, "Home");
  const tabStop = stop && isThere(chart, stop) ? stop : first;
  return {
    /** Under the pointer or with the focus. */
    active: active && isThere(chart, active) ? active : null,
    isThere: (at: PointAt) => isThere(chart, at),
    propsOf: (at: PointAt) => ({
      type: "button" as const,
      "aria-haspopup": "dialog" as const,
      "data-point": `${at.place} ${at.series}`,
      tabIndex: isSame(at, tabStop) ? 0 : -1,
      onPointerEnter: ({ pointerType }: { pointerType: string }) => {
        // A touch leads to the rows, under the number itself.
        if (pointerType !== "touch") setActive(at);
      },
      onPointerLeave: () => setActive((now) => (isSame(now, at) ? null : now)),
      onFocus: ({ currentTarget }: { currentTarget: HTMLElement }) => {
        setStop(at);
        if (currentTarget.matches(":focus-visible")) setActive(at);
      },
      onBlur: () => setActive((now) => (isSame(now, at) ? null : now)),
      onClick: ({ currentTarget }: { currentTarget: HTMLElement }) =>
        open(currentTarget, chart.places[at.place]!, at.series),
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const to = pointAfter(chart, at, event.key, { down });
        if (!to) return;
        event.preventDefault();
        event.currentTarget
          .closest("[data-chart]")
          ?.querySelector<HTMLElement>(`[data-point="${to.place} ${to.series}"]`)
          ?.focus();
      },
    }),
  };
}
