// A View as a timeline: a week, a month, a quarter or a year from the left to the right, and
// under it a line for each row with a day in there: a bar from the day it begins to the
// day it ends. Those before and after are counted, and a press goes to the nearest. The rows
// without a day are listed under it, as under a calendar.

import { pageTitle, type Day, type Page, type Property, type RowColour } from "@loom/contract";
import {
  addDays,
  dateInWords,
  daysIn,
  isDaySettable,
  nextStep,
  onTimeline,
  placeOf,
  rowsByDay,
  spanInWords,
  stepInWords,
  stepStart,
  ticksOf,
  type Span,
} from "@loom/databases";
import type { TimelineStep } from "@loom/contract";
import { inFigures, t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { weekdays } from "@loom/ui/lib/month";
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { useRef, type PointerEvent } from "react";
import { Emoji } from "../pages/page-icon.tsx";
import { TodayButton, WithoutDay, type CalendarProps } from "./month-parts.tsx";
import { RowButtons } from "./row-buttons.tsx";
import { colouredCard } from "./row-colours.ts";
import { useRowFacts } from "./row-facts.ts";
import { RowLink } from "./row-link.tsx";
import { RowMenu } from "./row-menu.tsx";
import { ShowMoreRows, useMost } from "./show-more-rows.tsx";
import { useShownRows } from "./shown-rows.ts";
import { stretchMark, useBarDrag } from "./use-bar-drag.ts";
import { useDayMoves, type DayMoves } from "./use-day-moves.tsx";
import { rowMark } from "./use-staying-row.ts";
import { NewListRow } from "./view-list.tsx";

/** How many lines show at first, and how many more each time. */
const linesAtOnce = 50;

const stretchAt = (day: Day, step: TimelineStep): Span => {
  const from = stepStart(day, step);
  return { from, to: addDays(nextStep(from, step), -1) };
};
const isIn = (day: Day, { from, to }: Span) => day >= from && day <= to;

/**
 * The day New starts a row on. `held` is what the row holds from its View or its Template;
 * else that is today, or the first day of what shows.
 */
export function dayOfNewIn(
  held: Day | null,
  { at, today, step }: { at: Day; today: Day; step: TimelineStep },
): Day {
  const stretch = stretchAt(at, step);
  return held ?? (isIn(today, stretch) ? today : stretch.from);
}

const share = (of: number) => `${of * 100}%`;

export function ViewTimeline({
  until,
  step,
  ...props
}: CalendarProps & { until: Property | null; step: TimelineStep }) {
  const { label, viewId, on, rows, valuesOf, today, stay, letGo, narrow, naming, unsure } = props;
  const at = useShownRows((state) => state.day[viewId]) ?? today;
  const goTo = (day: Day) => useShownRows.getState().goTo(viewId, day);
  const stretch = stretchAt(at, step);
  const placed = onTimeline(rows, { on, until, valuesOf, stretch });
  const moves = useDayMoves({
    on,
    ends: until ?? on,
    valuesOf,
    byDay: rowsByDay(rows, { on, valuesOf }),
    today,
    stay,
    letGo,
    follow: (day) => {
      if (!isIn(day, stretch)) goTo(day);
    },
  });
  const drag = useBarDrag(stretch, moves.give);
  const factsOf = useRowFacts(props);
  /** What it says of its days: with its time, where its Date alone says when it ends. */
  const daysOf = (id: string, span: Span) => {
    const values = valuesOf(id);
    return until && values[until.id] !== undefined
      ? spanInWords(span, today)
      : dateInWords(String(values[on.id]), today);
  };
  const most = useMost(viewId, linesAtOnce);
  const lines = useRef<HTMLDivElement>(null);
  const dayUnder = ({ clientX }: PointerEvent): Day => {
    const { left, width } = lines.current!.getBoundingClientRect();
    const days = daysIn(stretch);
    const nth = Math.floor(((clientX - left) / width) * days);
    return addDays(stretch.from, Math.min(days - 1, Math.max(0, nth)));
  };
  const newRow = naming?.day ? naming : null;
  const { aimed } = moves;
  return (
    <div role="region" aria-label={label} className="relative flex flex-col">
      <div className={cn("flex items-center gap-0.5 pb-1.5", !narrow && "pl-2")}>
        <span aria-live="polite" className="mr-1.5 font-medium text-strong">
          {stepInWords(stretch.from, step)}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("databases.view.stretch.before")}
          onClick={() => goTo(addDays(stretch.from, -1))}
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("databases.view.stretch.after")}
          onClick={() => goTo(addDays(stretch.to, 1))}
        >
          <ChevronRight />
        </Button>
        <TodayButton onClick={() => goTo(today)} />
      </div>
      {newRow && (
        <ul className={cn("flex flex-col border-t", !narrow && "mx-2")}>
          <NewListRow naming={newRow} />
        </ul>
      )}
      <Days {...{ stretch, step, today, narrow }} />
      <div
        ref={lines}
        {...stretchMark}
        {...(isDaySettable(on) && moves.targetAt(dayUnder))}
        // Beside it a thumb has each row's "…".
        className="relative min-h-24 border-y py-1.5 touch:mr-11"
      >
        <Grid {...{ stretch, step, today, narrow }} />
        {aimed && (
          <span
            aria-hidden
            className="absolute inset-y-0 bg-chosen"
            style={bar({ from: aimed, to: aimed }, stretch)}
          />
        )}
        {placed.shown.length > 0 ? (
          <ul aria-label={stepInWords(stretch.from, step)} className="relative flex flex-col">
            {placed.shown.slice(0, most).map(({ row, span }) => (
              <Line
                key={row.id}
                {...{ row, span, stretch, narrow, drag, moves }}
                says={daysOf(row.id, span)}
                facts={factsOf(row.id)}
                colour={props.colourOf(row.id)}
                properties={props.properties}
                mayMove={isDaySettable(on)}
                mayEnd={isDaySettable(until ?? on)}
              />
            ))}
          </ul>
        ) : (
          !unsure &&
          rows.length > 0 && (
            <p className="relative px-2 py-3 text-row text-muted-foreground">
              {t("databases.view.noneInStretch")}
            </p>
          )
        )}
      </div>
      <ShowMoreRows
        of={viewId}
        hidden={placed.shown.slice(most).map(({ row }) => row.id)}
        atOnce={linesAtOnce}
      />
      {(placed.before || placed.after) && (
        <div className="flex justify-between pt-1.5">
          {placed.before && (
            <Button
              data-on-paper=""
              variant="ghost"
              size="sm"
              onClick={() => goTo(placed.before!.nearest)}
            >
              <ArrowLeft />
              {t("databases.view.rowsBefore", {
                count: placed.before.count,
                number: inFigures(placed.before.count),
              })}
            </Button>
          )}
          {placed.after && (
            <Button
              data-on-paper=""
              variant="ghost"
              size="sm"
              className="ml-auto"
              onClick={() => goTo(placed.after!.nearest)}
            >
              {t("databases.view.rowsAfter", {
                count: placed.after.count,
                number: inFigures(placed.after.count),
              })}
              <ArrowRight />
            </Button>
          )}
        </div>
      )}
      <WithoutDay
        {...props}
        {...{ at, goTo, moves }}
        byDay={{ days: new Map(), none: placed.none }}
      />
      {moves.panel}
    </div>
  );
}

const bar = (span: Span, stretch: Span) => {
  const { at, long } = placeOf(span, stretch);
  return { left: share(at), width: share(long) };
};

interface DaysShown {
  stretch: Span;
  step: TimelineStep;
  today: Day;
}

/** What stands over the lines. Each bar says its days itself, to whoever doesn't see them. */
function Days({ stretch, step, today, narrow }: DaysShown & { narrow: boolean }) {
  const shortly = weekdays("short");
  const isByDay = step === "week" || step === "month";
  return (
    <div
      aria-hidden
      className="relative h-7 text-2xs text-muted-foreground tabular-nums touch:mr-11"
    >
      {ticksOf(stretch, step, narrow).map(({ day, label }, index) => {
        const isToday = isByDay && day === today;
        return (
          <span
            key={day}
            className={cn("absolute inset-y-0 flex items-center", isByDay && "justify-center")}
            style={
              isByDay
                ? bar({ from: day, to: day }, stretch)
                : { left: bar({ from: day, to: day }, stretch).left }
            }
          >
            <span
              className={cn(
                "whitespace-nowrap",
                !isByDay && "pl-1",
                isToday &&
                  label &&
                  "flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 font-semibold text-primary-foreground",
              )}
            >
              {step === "week" ? `${shortly[index]} ${label}` : label}
            </span>
          </span>
        );
      })}
    </div>
  );
}

/** A hairline at each day, week or month, where it is narrow at those with a name over them, and one for today. */
function Grid({ stretch, step, today, narrow }: DaysShown & { narrow: boolean }) {
  const now = placeOf({ from: today, to: today }, stretch);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {ticksOf(stretch, step, narrow).map(
        ({ day, label }) =>
          (label || !narrow) && (
            <span
              key={day}
              className="absolute inset-y-0 border-l"
              style={{ left: bar({ from: day, to: day }, stretch).left }}
            />
          ),
      )}
      {isIn(today, stretch) && (
        <span
          className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-primary"
          style={{ left: share(now.at + now.long / 2) }}
        />
      )}
    </div>
  );
}

/** The whole line leads to the row. Its words stand in the bar where that has room, else beside it. */
function Line({
  row,
  span: held,
  stretch,
  narrow,
  says,
  facts,
  colour,
  properties,
  drag,
  moves,
  mayMove,
  mayEnd,
}: {
  row: Page;
  span: Span;
  stretch: Span;
  narrow: boolean;
  says: string;
  facts: string[];
  colour: RowColour | null;
  properties: readonly Property[];
  drag: ReturnType<typeof useBarDrag>;
  moves: DayMoves;
  mayMove: boolean;
  mayEnd: boolean;
}) {
  const span = drag.spanOf(row.id, held);
  const isAway = span.to < stretch.from || span.from > stretch.to;
  const { at, long, isFromBefore, goesOn } = placeOf(
    isAway ? { from: held.from, to: held.from } : span,
    stretch,
  );
  const isRoomy = long >= (narrow ? 0.5 : 0.25);
  const isAtEnd = !isRoomy && at + long / 2 > 0.6;
  const words = (
    <span
      className={cn(
        "pointer-events-none flex min-w-0 items-baseline gap-1.5 px-2 text-xs",
        // Over the hairlines behind it.
        !isRoomy && "rounded-md bg-background group-aria-[current=true]/title:bg-transparent",
      )}
    >
      {row.icon && <Emoji>{row.icon}</Emoji>}
      <span className="truncate font-medium text-strong">{pageTitle(row)}</span>
      {facts.length > 0 && (
        <span className="truncate text-2xs text-muted-foreground">{facts.join(", ")}</span>
      )}
      <span className="sr-only">{says}</span>
    </span>
  );
  const end = "absolute inset-y-0 w-2 cursor-ew-resize touch:hidden";
  return (
    <li
      {...rowMark(row.id)}
      onKeyDown={moves.onKeyDown(row.id)}
      onClickCapture={drag.onClickCapture}
      className={cn("group/row relative h-9 touch:h-11", colour && colouredCard[colour])}
    >
      <RowLink
        row={row}
        as="line"
        title={[pageTitle(row), says, ...facts].join(", ")}
        className="flex h-full w-full items-center rounded-md outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span className="flex shrink-0 justify-end" style={{ width: share(at) }}>
          {isAtEnd && words}
        </span>
        <span
          data-bar=""
          {...(mayMove && drag.source(row.id, held, "all"))}
          className={cn(
            "relative flex h-7 min-w-1.5 shrink-0 items-center rounded-md shadow-card",
            // The line of the row beside the list is filled as the bars are.
            colour ? "bg-popover" : "bg-chosen group-aria-[current=true]/title:bg-popover",
            isFromBefore && "rounded-l-none",
            goesOn && "rounded-r-none",
            mayMove && "cursor-grab active:cursor-grabbing touch:cursor-pointer",
          )}
          style={{ width: share(long) }}
        >
          {isRoomy && words}
          {mayMove && !isFromBefore && mayEnd && (
            <span
              data-bar-start=""
              {...drag.source(row.id, held, "from")}
              className={cn(end, "left-0")}
            />
          )}
          {mayEnd && !goesOn && (
            <span
              data-bar-end=""
              {...drag.source(row.id, held, "to")}
              className={cn(end, "right-0")}
            />
          )}
        </span>
        {!isRoomy && !isAtEnd && words}
      </RowLink>
      <span className="absolute top-1/2 right-0 z-10 flex -translate-y-1/2 items-center gap-1 rounded-md touch:-right-11">
        <RowButtons
          row={row}
          properties={properties}
          onPressed={moves.onPressed(row.id)}
          className="flex-nowrap opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100"
        />
        <RowMenu row={row} days={moves.items(row)} size="icon-xs" />
      </span>
    </li>
  );
}
