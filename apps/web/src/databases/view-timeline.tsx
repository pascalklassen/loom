// A View as a timeline: a week, a month, a quarter or a year from the left to the right, and
// under it a line for each row with a day in there: a bar from the day it begins to the
// day it ends. Those before and after are counted, and a press goes to the nearest. The rows
// without a day are listed under it, as under a calendar.

import { pageTitle, type Day, type Page, type Property, type RowColour } from "@loom/contract";
import {
  addDays,
  dateInWords,
  daysTooEarly,
  waitedFor,
  waitsThrough,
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
import { inFigures, listed, t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { weekdays } from "@loom/ui/lib/month";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { use, useRef, useState, type PointerEvent } from "react";
import { flushSync } from "react-dom";
import { RowIcon } from "../pages/page-icon.tsx";
import { usePageNames } from "../pages/linked.ts";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { inView } from "./at-view.ts";
import { PagesPanel } from "./values/pages-value.tsx";
import { setValue } from "./database-query.ts";
import { OnlyToRead } from "./only-to-read.ts";
import { useWaitDrag, type WaitDrag } from "./use-wait-drag.ts";
import { WaitArrows, type BarPlace } from "./wait-arrows.tsx";
import type { Dependencies } from "./waits.ts";
import { StretchShown, WithoutDay, type CalendarProps } from "./month-parts.tsx";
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
/** How many of the rows that one waits for a line names. */
const namedAtMost = 3;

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
  dependencies,
  ...props
}: Omit<CalendarProps, "step"> & {
  until: Property | null;
  step: TimelineStep;
  dependencies: Dependencies | null;
}) {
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
  const lined = placed.shown.slice(0, most);
  const waiting = useWaiting(dependencies, { rows, valuesOf, dates: { from: on, until } });
  const lines = useRef<HTMLDivElement>(null);
  const dayUnder = ({ clientX }: PointerEvent): Day => {
    const { left, width } = lines.current!.getBoundingClientRect();
    const days = daysIn(stretch);
    const nth = Math.floor(((clientX - left) / width) * days);
    return addDays(stretch.from, Math.min(days - 1, Math.max(0, nth)));
  };
  /** Where a row's bar shows now, also while it is dragged, and how its words fit it. */
  const barOf = (row: Page, held: Span): BarNow => {
    const span = drag.spanOf(row.id, held);
    const isAway = span.to < stretch.from || span.from > stretch.to;
    const shown = isAway ? { from: held.from, to: held.from } : span;
    const place = placeOf(shown, stretch);
    const isRoomy = place.long >= (narrow ? 0.5 : 0.25);
    return { ...place, span: shown, isRoomy, isAtEnd: !isRoomy && place.at + place.long / 2 > 0.6 };
  };
  const newRow = naming?.day ? naming : null;
  const { aimed } = moves;
  return (
    <div role="region" aria-label={label} className="relative flex flex-col">
      <StretchShown
        name={stepInWords(stretch.from, step)}
        before={{
          label: t("databases.view.stretch.before"),
          run: () => goTo(addDays(stretch.from, -1)),
        }}
        after={{
          label: t("databases.view.stretch.after"),
          run: () => goTo(addDays(stretch.to, 1)),
        }}
        goToToday={() => goTo(today)}
        className={narrow ? undefined : "pl-2"}
      />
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
        className="relative min-h-24 border-y py-1.5 [--gap:--spacing(1)] [--line:--spacing(9)] touch:mr-11 touch:[--gap:--spacing(2)] touch:[--line:--spacing(11)]"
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
          <div className="relative">
            <WaitArrows
              arrows={waiting.arrowsOf(
                lined.map(({ row, span }) => ({ row, ...barOf(row, span) })),
              )}
            />
            <ul aria-label={stepInWords(stretch.from, step)} className="relative flex flex-col">
              {lined.map(({ row, span }) => (
                <Line
                  key={row.id}
                  {...{ row, drag, moves }}
                  bar={barOf(row, span)}
                  span={span}
                  dot={waiting.dotOf(row.id)}
                  waits={waiting.items(row)}
                  isAimed={waiting.drag?.over === row.id}
                  says={[daysOf(row.id, span), ...waiting.saysOf(row.id)].join(", ")}
                  facts={factsOf(row.id)}
                  colour={props.colourOf(row.id)}
                  properties={props.properties}
                  mayMove={isDaySettable(on)}
                  mayEnd={isDaySettable(until ?? on)}
                />
              ))}
            </ul>
          </div>
        ) : (
          !unsure &&
          rows.length > 0 && (
            <p className="relative px-2 py-3 text-row text-muted-foreground">
              {t("databases.view.noneInStretch")}
            </p>
          )
        )}
        {waiting.drag && <Linking {...waiting.drag.line} />}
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
      {waiting.panel}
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

interface BarNow extends ReturnType<typeof placeOf> {
  span: Span;
  /** Whether its words stand in it; else they are after it, or at the end before it. */
  isRoomy: boolean;
  isAtEnd: boolean;
}

/** What waits for what: the arrows, what each line says of it, and the dots that link two. */
function useWaiting(
  dependencies: Dependencies | null,
  {
    rows,
    valuesOf,
    dates,
  }: Pick<CalendarProps, "rows" | "valuesOf"> & {
    dates: { from: Property; until: Property | null };
  },
) {
  const queryClient = useQueryClient();
  const onlyToRead = use(OnlyToRead);
  const nameOf = usePageNames();
  const by = dependencies?.by;
  const [picking, setPicking] = useState<{ row: Page; at: HTMLElement } | null>(null);
  const its = (id: string) => (by ? waitedFor(by, valuesOf(id)).filter((each) => each !== id) : []);
  const { drag, source } = useWaitDrag({
    mayWait: (id, from) => id !== from && !its(id).includes(from) && !waitsThrough(from, id, its),
    link: (id, from) => {
      const row = rows.find((each) => each.id === id);
      if (!row || !by) return;
      void setValue(queryClient, row, by, by.single ? [from] : [...its(id), from]);
    },
  });
  /** What is done, or waits for something that is, is late for nothing. */
  const isOpen = (id: string, other: string) =>
    !dependencies!.isDone(id) && !dependencies!.isDone(other);
  const isEarly = (id: string, other: string) =>
    isOpen(id, other) && daysTooEarly(valuesOf(id), valuesOf(other), dates) > 0;
  return {
    drag,
    items: (row: Page): TreeMenuItem[] =>
      by
        ? [
            {
              label: t("databases.waits.pick", { property: by.name }),
              run: () =>
                setPicking({
                  row,
                  at: inView(`[data-row="${row.id}"]`)!.querySelector("[data-row-more]")!,
                }),
            },
          ]
        : [],
    /** Where a row's links are picked, while it is open. */
    panel: by && picking && (
      <PagesPanel
        row={picking.row}
        property={by}
        value={its(picking.row.id)}
        label={t("databases.cell.of", { property: by.name, row: pageTitle(picking.row) })}
        at={picking.at}
        keep={(value) => void setValue(queryClient, picking.row, by, value)}
        close={() => flushSync(() => setPicking(null))}
      />
    ),
    dotOf: (id: string) => (by && !onlyToRead ? source(id) : null),
    saysOf: (id: string): string[] => {
      const others = its(id);
      if (others.length === 0) return [];
      const named = others.slice(0, namedAtMost).map(nameOf);
      const count = others.length - named.length;
      const all = listed(count > 0 ? [...named, t("databases.waits.more", { count })] : named);
      const early = others.some((other) => isEarly(id, other));
      return [t(early ? "databases.waits.saysEarly" : "databases.waits.says", { rows: all })];
    },
    arrowsOf: (lines: readonly (BarNow & { row: Page })[]) => {
      const lineOf = new Map(lines.map(({ row }, line) => [row.id, line]));
      const place = (line: number): BarPlace => {
        const { at, long, isAtEnd, isRoomy } = lines[line]!;
        return {
          start: at,
          end: at + long,
          wordsBefore: isAtEnd,
          wordsAfter: !isRoomy && !isAtEnd,
        };
      };
      return lines.flatMap(({ row, span }, toLine) =>
        its(row.id).flatMap((other) => {
          const fromLine = lineOf.get(other);
          if (fromLine === undefined) return [];
          const ends = lines[fromLine]!.span.to;
          return {
            key: `${other} ${row.id}`,
            from: place(fromLine),
            to: place(toLine),
            fromLine,
            toLine,
            // By the days while one of them is dragged, and by the times too once it is let go.
            isEarly:
              isOpen(row.id, other) &&
              (span.from < ends || (span.from === ends && isEarly(row.id, other))),
          };
        }),
      );
    },
  };
}

/** From the dot to the pointer, while a row is being linked. */
const Linking = (line: WaitDrag["line"]) => (
  <svg aria-hidden className="pointer-events-none absolute inset-0 z-20 size-full text-landing">
    <line {...line} stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
    <circle cx={line.x2} cy={line.y2} r={3} fill="currentColor" />
  </svg>
);

/** The whole line leads to the row. Its words stand in the bar where that has room, else beside it. */
function Line({
  row,
  span: held,
  bar: { at, long, isFromBefore, goesOn, isRoomy, isAtEnd },
  dot,
  waits,
  isAimed,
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
  bar: BarNow;
  /** For the dot that is dragged onto a row that is to wait for this one. */
  dot: ReturnType<ReturnType<typeof useWaitDrag>["source"]> | null;
  /** For its "…": what it waits for. */
  waits: TreeMenuItem[];
  /** Whether such a dot is over this line, and would link it. */
  isAimed: boolean;
  says: string;
  facts: string[];
  colour: RowColour | null;
  properties: readonly Property[];
  drag: ReturnType<typeof useBarDrag>;
  moves: DayMoves;
  mayMove: boolean;
  mayEnd: boolean;
}) {
  const words = (
    <span
      className={cn(
        "pointer-events-none flex min-w-0 items-baseline gap-1.5 px-2 text-xs",
        // Over the hairlines behind it.
        !isRoomy && "rounded-md bg-background group-aria-[current=true]/title:bg-transparent",
        // The dot stands before them.
        dot && !isRoomy && !isAtEnd && !goesOn && "pl-4",
      )}
    >
      {row.icon && <RowIcon icon={row.icon} />}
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
            // What is behind it, as an arrow, doesn't show through.
            colour
              ? "bg-popover"
              : "bg-background bg-linear-to-r from-chosen to-chosen group-aria-[current=true]/title:bg-popover group-aria-[current=true]/title:bg-none",
            isFromBefore && "rounded-l-none",
            goesOn && "rounded-r-none",
            mayMove && "cursor-grab active:cursor-grabbing touch:cursor-pointer",
            isAimed && "ring-2 ring-landing",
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
      {dot && !goesOn && (
        <span
          data-link-dot=""
          aria-hidden
          {...dot}
          className="absolute top-1/2 z-10 flex size-4 -translate-y-1/2 cursor-crosshair items-center justify-center opacity-0 group-hover/row:opacity-100 active:opacity-100 touch:hidden"
          style={{ left: share(at + long) }}
        >
          <span className="size-2 rounded-full border-2 border-primary bg-background" />
        </span>
      )}
      <span className="absolute top-1/2 right-0 z-10 flex -translate-y-1/2 items-center gap-1 rounded-md touch:-right-11">
        <RowButtons
          row={row}
          properties={properties}
          onPressed={moves.onPressed(row.id)}
          className="flex-nowrap opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100"
        />
        <RowMenu row={row} days={[...moves.items(row), ...waits]} size="icon-xs" />
      </span>
    </li>
  );
}
