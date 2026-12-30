// A chart whose groups stand side by side: bars over days, and every line. The drawing is
// for the eyes; over it lie buttons, one for each bar or point, which say what it comes to
// and lead to its rows.

import {
  chartScale,
  figureName,
  looksLikeValues,
  stepOnAxis,
  tickInWords,
  type ChartPoint,
} from "@loom/databases";
import { cn } from "@loom/ui/lib/class-names";
import { useCallback, useState } from "react";
import { seriesColours, usePoints, type DrawnChart } from "./chart-points.ts";

const height = 220;
const heightNarrow = 180;
/** About the width of a digit of `text-xs`. */
const digit = 6.8;
/** Room for a number over the highest bar, and under the lowest. */
const labelRoom = 18;
const widestBar = 24;

export function ChartAlong({ narrow, ...drawn }: DrawnChart & { narrow: boolean }) {
  const { chart } = drawn;
  const { places, series, kind } = chart;
  const isLine = kind === "line";
  const { ref, width } = useWidth();
  const { active, isThere, propsOf } = usePoints(drawn);

  const values = places.flatMap(({ points }) => points.flatMap(({ value }) => value ?? []));
  const whole = series.every(({ total }) => !looksLikeValues(total));
  const scale = chartScale(values, { kind, whole });
  const ticks = scale.ticks.map((tick) => ({ tick, words: tickInWords(tick, series[0]!, scale) }));
  const gutter = Math.max(...ticks.map(({ words }) => words.length)) * digit + 8;
  const across = Math.max(0, width - gutter);
  const band = across / Math.max(1, places.length);
  // A number over each bar where all of them have room for theirs.
  const isLabelled =
    !isLine &&
    series.length === 1 &&
    places.every(({ points: [point] }) => point!.words.length * digit + 6 <= Math.max(band, 0));
  const top = isLabelled ? labelRoom : 6;
  const tall = narrow ? heightNarrow : height;
  const end = tall - (isLabelled && scale.from < 0 ? labelRoom : 1);
  const y = (value: number) => top + ((scale.to - value) / (scale.to - scale.from)) * (end - top);
  const base = y(Math.min(Math.max(0, scale.from), scale.to));
  const middle = (place: number) => gutter + band * (place + 0.5);
  const labels = labelsOf(drawn.chart, band);
  const at = active && places[active.place];

  return (
    <div ref={ref} data-chart={kind} className="relative w-full">
      {width > 0 && (
        <>
          <svg aria-hidden width={width} height={tall} className="block overflow-visible">
            {ticks.map(({ tick, words }) => (
              <g key={tick}>
                <line
                  x1={gutter}
                  x2={width}
                  y1={y(tick)}
                  y2={y(tick)}
                  className={tick === 0 && scale.from < 0 ? "stroke-input" : "stroke-border"}
                  shapeRendering="crispEdges"
                />
                <text
                  x={gutter - 8}
                  y={y(tick)}
                  dy="0.35em"
                  textAnchor="end"
                  className="fill-muted-foreground text-xs tabular-nums"
                >
                  {words}
                </text>
              </g>
            ))}
            {active &&
              (isLine ? (
                <line
                  x1={middle(active.place)}
                  x2={middle(active.place)}
                  y1={top}
                  y2={end}
                  className="stroke-input"
                  shapeRendering="crispEdges"
                />
              ) : (
                <rect
                  x={gutter + band * active.place}
                  y={top}
                  width={band}
                  height={end - top}
                  className="fill-accent"
                />
              ))}
            {isLine
              ? series.map((_, index) => (
                  <Line
                    key={index}
                    index={index}
                    isAlone={series.length === 1}
                    base={base}
                    spots={places.map(({ points }, place) => {
                      const { value } = points[index]!;
                      return value === null ? null : { x: middle(place), y: y(value) };
                    })}
                    active={active?.place ?? null}
                  />
                ))
              : places.map(({ id, points }, place) => (
                  <Bars
                    key={id}
                    points={points}
                    from={middle(place)}
                    band={band}
                    base={base}
                    y={y}
                    isLabelled={isLabelled}
                  />
                ))}
          </svg>
          <Labels labels={labels} middle={middle} />
          {places.flatMap((place, index) =>
            place.points.map((point, of) => {
              if (!isThere({ place: index, series: of })) return null;
              const near = isLine ? slice(place.points, of, y, tall) : null;
              const its = near
                ? { left: gutter + band * index, width: band, ...near }
                : {
                    left: gutter + band * index + (band / series.length) * of,
                    width: band / series.length,
                    top: 0,
                    height: tall,
                  };
              return (
                <button
                  key={`${place.id} ${of}`}
                  {...propsOf({ place: index, series: of })}
                  aria-label={`${place.name}, ${figureName(series[of]!)}: ${point.words}`}
                  className={cn(
                    "group absolute rounded-sm outline-none",
                    !near && "focus-visible:ring-2 focus-visible:ring-ring",
                  )}
                  style={its}
                >
                  {near && point.value !== null && (
                    // Its place is wide and may be flat: the focus is at the point itself.
                    <span
                      className="absolute left-1/2 size-4 -translate-1/2 rounded-full group-focus-visible:ring-2 group-focus-visible:ring-ring"
                      style={{ top: y(point.value) - near.top }}
                    />
                  )}
                </button>
              );
            }),
          )}
          {active && at && (
            <div
              aria-hidden
              data-chart-tip=""
              className="pointer-events-none absolute top-0 z-10 flex max-w-60 flex-col gap-0.5 rounded-lg bg-popover px-2.5 py-1.5 text-xs text-muted-foreground shadow-float"
              style={
                middle(active.place) < width / 2
                  ? { left: middle(active.place) + 12 + (isLine ? 0 : Math.min(band / 2, 20)) }
                  : {
                      right:
                        width - middle(active.place) + 12 + (isLine ? 0 : Math.min(band / 2, 20)),
                    }
              }
            >
              <span>{at.name}</span>
              {at.points.map(({ words }, index) => (
                <span key={index} className="flex items-center gap-1.5">
                  {series.length > 1 && (
                    <span
                      className={cn("h-0.5 w-3 shrink-0 rounded-full", seriesColours[index]!.bg)}
                    />
                  )}
                  <span className="font-medium text-strong tabular-nums">{words || "–"}</span>
                  <span
                    className={cn(
                      "min-w-0 truncate",
                      series.length > 1 && index === active.series && "text-foreground",
                    )}
                  >
                    {figureName(series[index]!)}
                  </span>
                </span>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** One place's bars, side by side, each from zero with its far end round. */
function Bars({
  points,
  from,
  band,
  base,
  y,
  isLabelled,
}: {
  points: readonly ChartPoint[];
  /** The middle of its place. */
  from: number;
  band: number;
  base: number;
  y: (value: number) => number;
  isLabelled: boolean;
}) {
  const count = points.length;
  const room = band < 5 ? band * 0.9 : band * 0.72;
  const gap = room / count > 5 ? 2 : 0;
  const width = Math.min(widestBar, (room - gap * (count - 1)) / count);
  const all = width * count + gap * (count - 1);
  return points.map(({ value, words }, index) => {
    const x = from - all / 2 + index * (width + gap);
    const label = isLabelled && words && (
      <text
        x={from}
        y={value !== null && value < 0 ? y(value) + 13 : y(value ?? 0) - 6}
        textAnchor="middle"
        // It may stand on a line of the scale.
        className="fill-muted-foreground stroke-background stroke-4 text-xs tabular-nums [paint-order:stroke]"
      >
        {words}
      </text>
    );
    if (value === null || value === 0) return <g key={index}>{label}</g>;
    const up = value > 0 ? 1 : -1;
    // However little it is, it is there.
    const end = Math.abs(y(value) - base) < 1 ? base - up : y(value);
    const round = Math.min(4, width / 2, Math.abs(end - base));
    const path = `M${x},${base}V${end + up * round}Q${x},${end} ${x + round},${end}H${x + width - round}Q${x + width},${end} ${x + width},${end + up * round}V${base}Z`;
    return (
      <g key={index}>
        <path d={path} data-bar={value} className={seriesColours[index]!.fill} />
        {label}
      </g>
    );
  });
}

type Spot = { x: number; y: number } | null;
const path = (run: readonly { x: number; y: number }[]) =>
  run.map(({ x, y }, at) => `${at === 0 ? "M" : "L"}${x},${y}`).join("");

/** A line through the places that have a value: it stops where one has none. */
function Line({
  spots,
  index,
  isAlone,
  base,
  active,
}: {
  spots: readonly Spot[];
  index: number;
  isAlone: boolean;
  base: number;
  active: number | null;
}) {
  const { stroke, soft, fill } = seriesColours[index]!;
  const runs: { x: number; y: number }[][] = [[]];
  for (const spot of spots) {
    if (spot) runs.at(-1)!.push(spot);
    else if (runs.at(-1)!.length > 0) runs.push([]);
  }
  return (
    <>
      {runs.map((run) =>
        run.length < 2 ? null : (
          <g key={run[0]!.x}>
            {isAlone && (
              <path
                d={`${path(run)}L${run.at(-1)!.x},${base}L${run[0]!.x},${base}Z`}
                className={soft}
              />
            )}
            <path
              d={path(run)}
              fill="none"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              className={stroke}
            />
          </g>
        ),
      )}
      {spots.map((spot, place) => {
        const isByItself = !spots[place - 1] && !spots[place + 1];
        if (!spot || (place !== active && !isByItself)) return null;
        return (
          <circle
            key={place}
            cx={spot.x}
            cy={spot.y}
            r={5}
            strokeWidth={2}
            className={cn(fill, "stroke-background")}
          />
        );
      })}
    </>
  );
}

/** Of the height over a place, what is nearer to this point than to the others. */
function slice(
  points: readonly ChartPoint[],
  of: number,
  y: (value: number) => number,
  tall: number,
): { top: number; height: number } {
  const spotOf = ({ value }: ChartPoint) => (value === null ? tall : y(value));
  const own = spotOf(points[of]!);
  const others = points.flatMap((point, index) =>
    index === of || point.words === "" ? [] : [{ spot: spotOf(point), index }],
  );
  const above = others.filter(({ spot, index }) => spot < own || (spot === own && index < of));
  const under = others.filter(({ spot, index }) => spot > own || (spot === own && index > of));
  const top = above.length === 0 ? 0 : (Math.max(...above.map(({ spot }) => spot)) + own) / 2;
  const end = under.length === 0 ? tall : (Math.min(...under.map(({ spot }) => spot)) + own) / 2;
  return { top, height: Math.max(0, end - top) };
}

interface AxisLabel {
  place: number;
  name: string;
  /** The year of its month, say, where that starts. */
  within: string;
  room: number;
}

/** Those that have room, evenly spaced from the first on. */
function labelsOf({ places, from }: DrawnChart["chart"], band: number): AxisLabel[] {
  const { step } = from;
  const all = places.map(({ id, name }) => (step ? stepOnAxis(id, step) : { name, within: "" }));
  const longest = Math.max(0, ...all.map(({ name }) => name.length)) * digit + 10;
  // The name of a month is short; any other name is cut where it is too long.
  const least = step ? longest : Math.min(longest, 72);
  const withinRoom = Math.max(0, ...all.map(({ within }) => within.length)) * digit + 8;
  for (let every = Math.max(1, Math.ceil(least / Math.max(band, 0.1))); ; every += 1) {
    const labels = all.flatMap(({ name, within }, place) =>
      place % every === 0 ? [{ place, name, within, room: band * every }] : [],
    );
    const told = labels.map((label, index) => ({
      ...label,
      within: label.within === labels[index - 1]?.within ? "" : label.within,
    }));
    const starts = told.filter(({ within }) => within !== "");
    const fits = starts.every(
      ({ place }, index) => index === 0 || (place - starts[index - 1]!.place) * band >= withinRoom,
    );
    if (fits || every >= all.length) return told;
  }
}

function Labels({
  labels,
  middle,
}: {
  labels: readonly AxisLabel[];
  middle: (place: number) => number;
}) {
  const hasWithin = labels.some(({ within }) => within !== "");
  return (
    <div
      aria-hidden
      className={cn("relative mt-1.5 text-xs text-muted-foreground", hasWithin ? "h-9" : "h-5")}
    >
      {labels.map(({ place, name, within, room }) => (
        <span
          key={place}
          className="absolute flex -translate-x-1/2 flex-col items-center"
          style={{ left: middle(place), width: Math.max(room - 4, 0) }}
        >
          <span className="max-w-full truncate" title={name}>
            {name}
          </span>
          {within && <span className="whitespace-nowrap">{within}</span>}
        </span>
      ))}
    </div>
  );
}

/** The width it has, 0 until that is known, which is before it is first painted. */
function useWidth() {
  const [width, setWidth] = useState(0);
  const ref = useCallback((element: HTMLElement | null) => {
    if (!element) return;
    const measure = () => {
      if (element.clientWidth > 0) setWidth(element.clientWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}
