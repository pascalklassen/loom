// The charts whose groups stand one under the other, where a name of any length has room:
// bars over a Status or a Choice, and the parts of a whole. Each line says its number, and
// leads to its rows.

import { figureName, shareInWords } from "@loom/databases";
import { cn } from "@loom/ui/lib/class-names";
import { useRef } from "react";
import { ShowMore } from "../shell/show-more.tsx";
import { seriesColours, usePoints, type DrawnChart } from "./chart-points.ts";
import { useMost } from "./show-more-rows.tsx";
import { useShownRows } from "./shown-rows.ts";

const linesAtOnce = 30;

interface Down extends DrawnChart {
  /** Whose number of lines it is that show. */
  of: string;
  narrow: boolean;
}

/** The first lines of a long chart, and what shows more of them. */
function useLines({ chart, of }: Down) {
  const list = useRef<HTMLUListElement>(null);
  const most = useMost(`${of} chart`, linesAtOnce);
  return {
    list,
    shown: chart.places.slice(0, most),
    more: (
      <ShowMore
        className="mt-1.5"
        more={chart.places.length - most}
        atOnce={linesAtOnce}
        inLine
        onShow={() => useShownRows.getState().show(`${of} chart`, most + linesAtOnce)}
        firstOfThem={() => list.current?.querySelector<HTMLElement>(`[data-point="${most} 0"]`)}
      />
    ),
  };
}

export function ChartDown(of: Down) {
  const { chart, narrow } = of;
  const { places, series } = chart;
  const { isThere, propsOf } = usePoints(of, { down: true });
  const { list, shown, more } = useLines(of);
  const values = places.flatMap(({ points }) => points.flatMap(({ value }) => value ?? []));
  const [least, most] = [Math.min(0, ...values), Math.max(0, ...values)];
  /** In percent of the room for bars. */
  const long = (value: number) => (Math.abs(value) / (most - least || 1)) * 100;
  const zero = long(least);
  const isAlone = series.length === 1;
  return (
    // Wider, a number would stand too far from a short bar.
    <div data-chart="bars" className="max-w-3xl">
      <ul
        ref={list}
        className={cn(
          "grid items-center gap-x-3 text-row",
          narrow ? "grid-cols-[1fr_auto]" : "grid-cols-[fit-content(28%)_1fr_auto]",
          isAlone ? "gap-y-0.5" : "gap-y-2",
        )}
      >
        {shown.map((place, index) => (
          <li
            key={place.id}
            className={cn(
              "relative col-span-full grid grid-cols-subgrid items-center rounded-lg px-2 py-1",
              isAlone && "has-[button:hover]:bg-accent",
            )}
          >
            <span
              className={cn(
                "line-clamp-2 wrap-anywhere text-foreground",
                narrow && "col-span-full",
              )}
              style={narrow ? undefined : { gridRow: `span ${series.length}` }}
            >
              {place.name}
            </span>
            {place.points.map(({ value, words }, at) => {
              if (!isThere({ place: index, series: at })) return null;
              return (
                <button
                  key={at}
                  {...propsOf({ place: index, series: at })}
                  aria-label={`${place.name}, ${figureName(series[at]!)}: ${words}`}
                  className={cn(
                    "col-span-2 grid grid-cols-subgrid items-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11",
                    !narrow && "col-start-2",
                    // Alone in its line, all of that is pressed.
                    isAlone ? "after:absolute after:inset-0" : "hover:bg-accent",
                  )}
                >
                  <span className={cn("relative block", isAlone ? "h-4" : "h-3")}>
                    {least < 0 && (
                      <span
                        className="absolute -inset-y-1 w-px bg-input"
                        style={{ left: `${zero}%` }}
                      />
                    )}
                    {value !== null && value !== 0 && (
                      <span
                        data-bar={value}
                        className={cn(
                          "absolute inset-y-0 min-w-px",
                          value > 0 ? "rounded-r-sm" : "rounded-l-sm",
                          seriesColours[at]!.bg,
                        )}
                        style={{
                          left: `${value > 0 ? zero : zero - long(value)}%`,
                          width: `${long(value)}%`,
                        }}
                      />
                    )}
                  </span>
                  <span
                    className={cn(
                      "text-right tabular-nums",
                      // It can't be worked out.
                      value === null ? "text-muted-foreground" : "text-strong",
                    )}
                  >
                    {words}
                  </span>
                </button>
              );
            })}
          </li>
        ))}
      </ul>
      {more}
    </div>
  );
}

const partsApart = 12;
const colourOf = (colour: number | undefined) =>
  colour === undefined ? "bg-muted-foreground" : seriesColours[colour]!.bg;

/** One bar that is the whole, and a line for each part of it. */
export function ChartParts(of: Down) {
  const { chart } = of;
  const { active, propsOf } = usePoints(of, { down: true });
  const { list, shown, more } = useLines(of);
  const shareOf = (place: (typeof chart.places)[number]) => place.points[0]!.share ?? 0;
  // In the order of the lines under it. Of very many the last are too small to tell apart.
  const apart = chart.places.filter((place) => shareOf(place) > 0).slice(0, partsApart);
  const rest = 1 - apart.reduce((sum, place) => sum + shareOf(place), 0);
  const isDim = (at: number) => active !== null && at !== Math.min(active.place, apart.length);
  return (
    <div data-chart="parts" className="flex max-w-3xl flex-col gap-3">
      <div aria-hidden className="flex h-7 gap-0.5 overflow-hidden rounded-md">
        {apart.map((place, index) => (
          <span
            key={place.id}
            data-part={place.name}
            className={cn("min-w-0.5", colourOf(place.colour), isDim(index) && "opacity-40")}
            style={{ flexGrow: shareOf(place) }}
          />
        ))}
        {rest > 1e-9 && (
          <span
            className={cn("min-w-0.5 bg-muted-foreground", isDim(apart.length) && "opacity-40")}
            style={{ flexGrow: rest }}
          />
        )}
      </div>
      <div>
        <ul
          ref={list}
          className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] gap-x-3 gap-y-0.5 text-row"
        >
          {shown.map((place, index) => (
            <li key={place.id} className="col-span-full grid grid-cols-subgrid">
              <button
                {...propsOf({ place: index, series: 0 })}
                className="col-span-full grid grid-cols-subgrid items-center rounded-lg px-2 py-1 text-left touch:min-h-11 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className={cn("size-2.5 rounded-sm", colourOf(place.colour))} />
                <span className="wrap-anywhere">
                  {place.name}
                  <span className="sr-only">: </span>
                </span>
                <span className="text-right text-muted-foreground tabular-nums">
                  {place.points[0]!.words}
                  <span className="sr-only">, </span>
                </span>
                <span className="text-right text-strong tabular-nums">
                  {shareInWords(shareOf(place))}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {more}
      </div>
    </div>
  );
}
