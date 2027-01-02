// A View as a chart: what its totals come to for each of its groups, one beside the other.
// What stands along it, which totals it can draw, how much of the whole a group is and why
// something can't be drawn is decided here; what draws it only needs a place for each.

import {
  noValueColumn,
  type ChartKind,
  type DatabaseSetup,
  type Day,
  type GroupStep,
  type NumberLook,
  type TotalKind,
  type View,
} from "@loom/contract";
import { dayFrom, dayOf } from "@loom/formula";
import { t } from "@loom/language";
import { dayWithoutYear, shortMonth, shortMonthAndYear } from "./days.ts";
import { inLook } from "./numbers.ts";
import {
  groupNamed,
  groupsFrom,
  groupsOf,
  nextStep,
  stepName,
  stepStart,
  type Around,
  type Group,
  type GroupedBy,
  type NamedGroup,
} from "./groups.ts";
import {
  figureName,
  looksLikeValues,
  totalInWords,
  totalsIn,
  workTotal,
  type CountingTotal,
  type OverRows,
  type Total,
} from "./totals.ts";

export const chartName = (kind: ChartKind): string => t(`databases.charts.${kind}`);

type Properties = Pick<DatabaseSetup, "properties">;
type Charted = Pick<View, "totals" | "groups" | "chart">;

/** More can't be told apart by their colours. */
export const mostSeries = 4;
/** More days or weeks than this are a line of nothing that can be read, so longer steps are drawn. */
const mostSteps = 400;

/** What one total comes to in one place. */
export interface ChartPoint {
  came: Total;
  /** Null where there is nothing to draw: it has no value, or can't be worked out. */
  value: number | null;
  /** "31,50 €"; "" for nothing, Excel's code where it can't be worked out. */
  words: string;
  /** How much of the whole it is, from 0 to 1, where parts are drawn. */
  share?: number;
}

export interface ChartPlace<Row> extends NamedGroup {
  /** What it adds up: its own rows, and those of all before it where they are added up. */
  rows: readonly Row[];
  /** One for each of the chart's `series`. */
  points: readonly ChartPoint[];
  /** Of a part: which colour it has, counted from 0. The small ones and those without a value have none. */
  colour?: number;
}

export interface Chart<Row> {
  kind: ChartKind;
  running: boolean;
  /** What stands along it, by the steps that are drawn. */
  from: GroupedBy;
  series: readonly CountingTotal[];
  /** From the first to the last; parts from the largest to the smallest. */
  places: readonly ChartPlace<Row>[];
  /** Of parts: what they are together, in words. */
  whole?: string;
  /** What isn't in it, or not as the View says: a sentence each. */
  notes: readonly string[];
  /** Why nothing can be drawn, in a sentence. */
  refused: string | null;
}

/** What the totals of a View without any are: how many rows there are. */
const theRows: CountingTotal = { property: null, total: "count" };

/** Those whose groups together are the whole. */
const addsUp: ReadonlySet<TotalKind> = new Set(["count", "filled", "empty", "ticked", "sum"]);

/** What a total's numbers are of: two of one kind can stand on one scale. Null for a day and for words. */
const kindOfNumber = ({ property, total }: CountingTotal): NumberLook | "number" | "rows" | null =>
  total === "earliest" || total === "latest" || total === "values"
    ? null
    : property && looksLikeValues(total)
      ? (property.look ?? "number")
      : "rows";

const isNumber = (total: CountingTotal) => kindOfNumber(total) !== null;

/** The totals a chart draws, and why it leaves out the others. */
export function seriesOf(
  setup: Properties,
  view: Charted,
): { series: CountingTotal[]; notes: string[] } {
  const all = totalsIn(setup, view);
  if (all.length === 0) return { series: [theRows], notes: [] };
  const isParts = view.chart.kind === "parts";
  const first = all.find((total) => (isParts ? addsUp.has(total.total) : isNumber(total)));
  if (!first) return { series: [], notes: [] };
  if (isParts) {
    const isAlone = all.length === 1;
    return {
      series: [first],
      notes: isAlone ? [] : [t("databases.chart.onlyPartsOf", { total: figureName(first) })],
    };
  }
  const isAlike = (total: CountingTotal) => kindOfNumber(total) === kindOfNumber(first);
  const alike = all.filter(isAlike);
  const notes: string[] = all.flatMap((total): string | string[] => {
    if (isAlike(total)) return [];
    return isNumber(total)
      ? t("databases.chart.anotherKind", { total: figureName(total), first: figureName(first) })
      : t(total.total === "values" ? "databases.chart.isWords" : "databases.chart.isADay", {
          total: figureName(total),
        });
  });
  if (alike.length > mostSeries) notes.push(t("databases.chart.onlyFirst", { most: mostSeries }));
  return { series: alike.slice(0, mostSeries), notes };
}

export interface ToChart extends OverRows, Omit<Around, "today"> {
  setup: Properties;
  view: Charted;
  today: Day;
}

/** The chart of the rows that fit a View; null where nothing says what stands along it. */
export function chartOf<Row extends { id: string }>(
  rows: readonly Row[],
  { setup, view, today, titleOf, ...over }: ToChart,
): Chart<Row> | null {
  const grouped = groupsFrom(setup, view);
  if (!grouped.by) return null;
  const { kind } = view.chart;
  const isParts = kind === "parts";
  const running = view.chart.running && !isParts;
  const { series, notes } = seriesOf(setup, view);
  const around = { today, titleOf };
  const found = groupsOf(rows, grouped, { ...over, setup, view: { sorts: [] }, ...around });
  const along = isParts ? { from: grouped, groups: found } : alongDays(found, grouped);
  if (along.from.step !== grouped.step) {
    notes.push(
      t("databases.chart.tooMany", {
        steps: t(`databases.manySteps.${grouped.step!}`),
        step: t(`databases.stepsWithin.${along.from.step!}`),
      }),
    );
  }
  // An axis of days has no place for a row without one.
  const without = along.from.step && !isParts ? found.find(({ id }) => id === noValueColumn) : null;
  if (without) {
    const { length } = without.rows;
    notes.push(t("databases.chart.withoutValue", { count: length, property: grouped.by.name }));
  }
  const before: Row[] = [];
  const places = along.groups.map((group): ChartPlace<Row> => {
    if (running) before.push(...group.rows);
    const its = running ? [...before] : group.rows;
    // A step without rows is a bar of nothing, but no place a line goes through.
    const isGap = its.length === 0 && kind === "line";
    return {
      ...groupNamed(along.from, group.id, around),
      rows: its,
      points: series.map((total) => {
        const came = workTotal(its, total, over);
        const value = isGap || "failure" in came ? null : came.value;
        return {
          came,
          value: typeof value === "number" ? value : null,
          words: isGap ? "" : totalInWords(came, today),
        };
      }),
    };
  });
  const chart = { kind, running, from: along.from, series, places, notes, refused: null };
  const [none] = series.length === 0 ? totalsIn(setup, view) : [];
  if (none) {
    const refused = isParts
      ? t("databases.chart.noWhole", { total: figureName(none) })
      : t(none.total === "values" ? "databases.chart.onlyWords" : "databases.chart.onlyDays", {
          total: figureName(none),
        });
    return { ...chart, places: [], refused };
  }
  return isParts ? inParts(chart, series[0]!) : chart;
}

/** Every step from the first to the last, those without rows too; other groups as they are. */
function alongDays<Row>(
  groups: readonly Group<Row>[],
  from: GroupedBy,
): { from: GroupedBy; groups: Pick<Group<Row>, "id" | "rows">[] } {
  if (!from.step) return { from, groups: [...groups] };
  const days = groups.filter(({ id }) => id !== noValueColumn);
  const steps: GroupStep[] = ["day", "week", "month", "quarter", "year"];
  for (const step of steps.slice(steps.indexOf(from.step))) {
    const inStep = Map.groupBy(days, ({ id }) => stepStart(id, step));
    const all = everyStep([...inStep.keys()], step);
    if (!all) continue;
    return {
      from: { ...from, step },
      groups: all.map((id) => ({ id, rows: (inStep.get(id) ?? []).flatMap((each) => each.rows) })),
    };
  }
  // Someone wrote a year that is thousands away: those that have rows will do.
  return { from, groups: days };
}

/** Null where there are too many. */
function everyStep(starts: readonly Day[], step: GroupStep): Day[] | null {
  const all = starts.slice(0, 1);
  while (all.length > 0 && all.at(-1)! < starts.at(-1)!) {
    if (all.length === mostSteps) return null;
    all.push(nextStep(all.at(-1)!, step));
  }
  return all;
}

/** How much of the whole each is, the largest first; or why there is no whole. */
function inParts<Row>(chart: Chart<Row>, total: CountingTotal): Chart<Row> {
  const refuse = (refused: string) => ({ ...chart, refused });
  const failed = chart.places.find(({ points }) => "failure" in points[0]!.came);
  if (failed) {
    const { came } = failed.points[0]!;
    const why = "failure" in came ? came.failure.why : "";
    return refuse(
      t("databases.chart.failed", { total: figureName(total), place: failed.name, why }),
    );
  }
  const below = chart.places.find(({ points }) => (points[0]!.value ?? 0) < 0);
  if (below) {
    return refuse(
      t("databases.chart.belowZero", { place: below.name, amount: below.points[0]!.words }),
    );
  }
  const whole = chart.places.reduce((sum, { points }) => sum + (points[0]!.value ?? 0), 0);
  if (whole === 0 && chart.places.length > 0) {
    return refuse(t("databases.chart.zero", { total: figureName(total) }));
  }
  const places = chart.places
    .map((place) => {
      const [point] = place.points;
      return { ...place, points: [{ ...point!, share: (point!.value ?? 0) / whole }] };
    })
    .toSorted((a, b) => b.points[0]!.share - a.points[0]!.share);
  // In the groups' own order: a part keeps its colour while it only grows past another one.
  const large = new Set(places.filter(({ id }) => id !== noValueColumn).slice(0, mostSeries));
  const inOrder = chart.places.flatMap(({ id }) =>
    places.filter((each) => each.id === id && large.has(each)),
  );
  return {
    ...chart,
    whole: totalInWords({ ...total, value: clean(whole) }),
    places: places.map((place) =>
      large.has(place) ? { ...place, colour: inOrder.indexOf(place) } : place,
    ),
  };
}

/** "42%", and "<1%" for what is there all the same. */
export const shareInWords = (share: number): string =>
  share > 0 && share < 0.01 ? `<${inWhole(0.01)}` : inWhole(share);
const inWhole = (share: number) => inLook(share, "percent", { maximumFractionDigits: 0 });

/** What is wrong with one that can't be worked out, for the first place it can't be for. */
export function failedInChart(chart: Chart<unknown>): { waits: boolean; note: string } | null {
  const failed = chart.places.flatMap(({ name, points }) =>
    points.flatMap(({ came }) => ("failure" in came ? [{ name, came, why: came.failure }] : [])),
  );
  const [first] = failed;
  if (!first) return null;
  const { why, waits } = first.why;
  return {
    waits: waits === true,
    note: t("databases.chart.failed", { total: figureName(first.came), place: first.name, why }),
  };
}

/** The chart as a table: a line for each place, in its order, with what each total comes to. */
export function chartAsTable(chart: Chart<unknown>): { head: string[]; lines: string[][] } {
  const isParts = chart.kind === "parts";
  const { by, step } = chart.from;
  return {
    head: [
      step ? stepName(step) : by.name,
      ...chart.series.map(figureName),
      ...(isParts ? [t("databases.chart.share")] : []),
    ],
    lines: chart.places.map(({ name, points }) => [
      name,
      ...points.map(({ words }) => words || "–"),
      ...(isParts ? [shareInWords(points[0]!.share ?? 0)] : []),
    ]),
  };
}

// -- where it stands

export interface ChartScale {
  from: number;
  to: number;
  /** Both ends and what lies between, evenly. */
  ticks: readonly number[];
}

/**
 * Between which round numbers the values stand. A bar has its length from zero. A line starts
 * elsewhere only where all of it is far from there and would be flat.
 */
export function chartScale(
  values: readonly number[],
  { kind, whole = false, about = 4 }: { kind: ChartKind; whole?: boolean; about?: number },
): ChartScale {
  if (values.length === 0) return { from: 0, to: 1, ticks: [0, 1] };
  const [least, most] = [Math.min(...values), Math.max(...values)];
  const isFar = kind === "line" && least * most > 0 && most !== least && isFarFromZero(least, most);
  const [low, high] = isFar ? [least, most] : [Math.min(0, least), Math.max(0, most)];
  if (low === high) return { from: 0, to: 1, ticks: [0, 1] };
  const step = roundStep((high - low) / about, whole);
  const [first, last] = [Math.floor(low / step), Math.ceil(high / step)];
  const ticks = Array.from({ length: last - first + 1 }, (_, index) =>
    clean((first + index) * step),
  );
  return { from: ticks[0]!, to: ticks.at(-1)!, ticks };
}
const isFarFromZero = (least: number, most: number) =>
  Math.min(Math.abs(least), Math.abs(most)) > 2 * (most - least);

/** 1, 2, 2.5 or 5 of tens, tenths and so on: the smallest that isn't under it, or of `whole` ones that. */
function roundStep(rough: number, whole: boolean): number {
  const ten = 10 ** Math.floor(Math.log10(rough));
  const steps = [1, 2, 2.5, 5, 10].map((each) => clean(each * ten));
  const isRight = (step: number) => step >= rough * (1 - 1e-9);
  return whole
    ? (steps.find((step) => isRight(step) && Number.isInteger(step)) ?? 1)
    : (steps.find(isRight) ?? steps.at(-1)!);
}
const clean = (value: number) => Number(value.toPrecision(12)) + 0;

/** "200 €", "0.5", "£12.5k": a number of the scale, as short as it can be. */
export function tickInWords(value: number, of: CountingTotal, { from, to }: ChartScale): string {
  const kind = kindOfNumber(of);
  const look = kind && kind !== "rows" && kind !== "number" ? kind : undefined;
  const isLarge = Math.max(Math.abs(from), Math.abs(to)) >= 10_000;
  return inLook(value, look, {
    ...(isLarge ? { notation: "compact" as const } : {}),
    minimumFractionDigits: 0,
    maximumFractionDigits: isLarge ? 2 : kind === "percent" ? 4 : 10,
  });
}

/**
 * A step under a chart, where there is little room: "Jan", and once for all of a year "2026"
 * under it.
 */
export function stepOnAxis(start: Day, step: GroupStep): { name: string; within: string } {
  const { year, month, day } = dayOf(dayFrom(start)!);
  switch (step) {
    case "day":
      return { name: String(day), within: shortMonthAndYear(start) };
    case "week":
      return { name: dayWithoutYear(start), within: String(year) };
    case "month":
      return { name: shortMonth(start), within: String(year) };
    case "quarter":
      return { name: `Q${(month + 2) / 3}`, within: String(year) };
    case "year":
      return { name: String(year), within: "" };
  }
}
