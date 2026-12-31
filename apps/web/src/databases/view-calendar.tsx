// A View as a calendar: a month of days, in weeks as the person has them, each with its rows. Three show, and
// "2 more" opens the day. One over several days is a bar across them, above the others. Where there is no room for rows on the days, that is
// one-month.tsx. The rows without a day are counted under either, and listed on a press.

import { pageTitle, type Day, type Page, type RowColour } from "@loom/contract";
import {
  addDays,
  barsIn,
  daysIn,
  isDaySettable,
  isOverDays,
  longDay,
  rowsByDay,
  throughTheDay,
  type CalendarBar,
} from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { ledBy, monthName, monthsOn, weekdays, weeksOf } from "@loom/ui/lib/month";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { use, useLayoutEffect, useRef, type PointerEvent } from "react";
import { Emoji } from "../pages/page-icon.tsx";
import { TodayButton, WithoutDay, type CalendarProps, type MonthProps } from "./month-parts.tsx";
import { NewRowTitle } from "./new-row.tsx";
import { OneMonth } from "./one-month.tsx";
import { OnlyToRead } from "./only-to-read.ts";
import { RowButtons } from "./row-buttons.tsx";
import { colouredCard } from "./row-colours.ts";
import { useFactsOfADay } from "./row-facts.ts";
import { RowLink } from "./row-link.tsx";
import { RowMenu } from "./row-menu.tsx";
import { useAskedRows, useShownRows } from "./shown-rows.ts";
import { dayMark, markOf, useDayMoves } from "./use-day-moves.tsx";
import { rowMark } from "./use-staying-row.ts";

/** How many rows of a day show until it is opened. */
const onADay = 3;
/** The day a View's calendar is at in this window: today, until the person goes elsewhere. */
export const dayAt = (viewId: string, today: Day): Day =>
  useShownRows.getState().day[viewId] ?? today;

/**
 * The day New starts a row on. `held` is what the row holds from its View or its Template.
 * Where one day's rows show it is that day, else today, or the first of the month that shows.
 */
export function dayOfNew(
  held: Day | null,
  { at, today, narrow }: { at: Day; today: Day; narrow: boolean },
): Day {
  if (narrow) return at;
  return held ?? (monthOf(at) === monthOf(today) ? today : `${monthOf(at)}-01`);
}
const monthOf = (day: Day) => day.slice(0, 7);

export function ViewCalendar(props: CalendarProps & { isSorted: boolean }) {
  const { viewId, on, rows, valuesOf, today, stay, letGo, narrow, isSorted } = props;
  const at = useShownRows((state) => state.day[viewId]) ?? today;
  const goTo = (day: Day) => useShownRows.getState().goTo(viewId, day);
  const byDay = rowsByDay(isSorted ? rows : throughTheDay(rows, { on, valuesOf }), {
    on,
    valuesOf,
  });
  const moves = useDayMoves({
    on,
    ends: on,
    valuesOf,
    byDay,
    today,
    stay,
    letGo,
    // Where all days of the month show, one that is in sight already moves nothing.
    follow: (day) => {
      if (narrow || !weeksOf(at).some((week) => week.includes(day))) goTo(day);
    },
  });
  const month: MonthProps = { ...props, at, goTo, byDay, moves };
  return (
    <>
      {narrow ? <OneMonth {...month} /> : <WholeMonth {...month} />}
      {moves.panel}
    </>
  );
}

function WholeMonth(props: MonthProps) {
  const {
    label,
    viewId,
    at,
    goTo,
    byDay,
    moves,
    today,
    naming,
    startOn,
    staying,
    properties,
    colourOf,
    on,
    valuesOf,
  } = props;
  const factsOf = useFactsOfADay(props);
  const goingOver = [...byDay.days.values()]
    .flat()
    .filter(({ id }) => isOverDays(valuesOf(id)[on.id]));
  const shortly = weekdays("short");
  const opened = useAskedRows();
  // A key may lead to a day of a month that has yet to show.
  const led = useRef(false);
  useLayoutEffect(() => {
    if (led.current) markOf(at)?.focus();
    led.current = false;
  }, [at]);
  return (
    <div role="region" aria-label={label} className="relative flex flex-col">
      <div className="flex items-center gap-0.5 pb-1.5 pl-2">
        <span aria-live="polite" className="mr-1.5 font-medium text-strong">
          {monthName(at)}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("databases.view.monthBefore")}
          onClick={() => goTo(monthsOn(at, -1))}
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("databases.view.monthAfter")}
          onClick={() => goTo(monthsOn(at, 1))}
        >
          <ChevronRight />
        </Button>
        <TodayButton onClick={() => goTo(today)} />
      </div>
      <table aria-label={monthName(at)} className="w-full table-fixed border-collapse">
        <thead>
          <tr>
            {weekdays().map((name, index) => (
              <th
                key={name}
                scope="col"
                abbr={name}
                className="h-7 px-2 text-left text-2xs font-normal text-muted-foreground"
              >
                {shortly[index]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeksOf(at).map((week) => {
            const stretch = { from: week[0]!, to: week[6]! };
            const bars = barsIn(goingOver, { on, valuesOf, stretch });
            const lanes = bars.filter(({ lane }) => lane < onADay);
            return (
              <tr key={week[0]}>
                {week.map((day) => {
                  const over = lanes.filter(isOn(day));
                  const taken = Math.max(0, ...over.map(({ lane }) => lane + 1));
                  const rows = [
                    ...bars
                      .filter(({ lane }) => lane >= onADay)
                      .filter(isOn(day))
                      .map(({ row }) => row),
                    ...(byDay.days.get(day) ?? []).filter((row) => !goingOver.includes(row)),
                  ];
                  const key = `${viewId}:${day}`;
                  const isOpen = opened(key) !== undefined;
                  const most = onADay - taken;
                  const shown = rows.filter(
                    ({ id }, index) => isOpen || index < most || id === staying,
                  );
                  const newRow = naming?.day === day ? naming : null;
                  return (
                    <td
                      key={day}
                      {...moves.target(day, (event) => dayUnder(event, day))}
                      className="group/day h-28 border p-1 align-top data-over:bg-chosen"
                    >
                      <div className="flex min-h-6 items-center">
                        <DayNumber
                          day={day}
                          today={today}
                          isOutside={monthOf(day) !== monthOf(at)}
                        />
                        {startOn && (
                          <span className="ml-auto flex opacity-0 group-hover/day:opacity-100 has-focus-visible:opacity-100 touch:opacity-100">
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              {...dayMark(day)}
                              // The arrows go from day to day, as in the date picker.
                              tabIndex={day === at ? 0 : -1}
                              aria-label={t("databases.view.newOn", { day: longDay(day) })}
                              title={t("databases.view.newOn", { day: longDay(day) })}
                              onClick={({ currentTarget }) => startOn(day, currentTarget)}
                              onKeyDown={(event) => {
                                const next = event.altKey ? undefined : ledBy(event.key, day);
                                if (!next) return;
                                event.preventDefault();
                                led.current = true;
                                goTo(next);
                              }}
                            >
                              <Plus />
                            </Button>
                          </span>
                        )}
                      </div>
                      {(taken > 0 || shown.length > 0 || newRow) && (
                        <ul aria-label={longDay(day)} className="mt-1 flex flex-col gap-1.5">
                          {Array.from({ length: taken }, (_, lane) => {
                            const bar = over.find(
                              (each) => each.lane === lane && each.from === day,
                            );
                            if (!bar) return <li key={lane} aria-hidden className={barHeight} />;
                            const { id } = bar.row;
                            return (
                              <BarRow
                                key={id}
                                bar={bar}
                                facts={factsOf(id)}
                                colour={colourOf(id)}
                                properties={properties}
                                moves={moves}
                                isSettable={isDaySettable(on)}
                              />
                            );
                          })}
                          {newRow && (
                            <li className="flex min-h-8 items-center rounded-md bg-popover shadow-card touch:min-h-11">
                              <NewRowTitle naming={newRow} />
                            </li>
                          )}
                          {shown.map((row) => (
                            <DayRow
                              key={row.id}
                              row={row}
                              facts={factsOf(row.id)}
                              colour={colourOf(row.id)}
                              properties={properties}
                              moves={moves}
                              isSettable={isDaySettable(on)}
                            />
                          ))}
                        </ul>
                      )}
                      {rows.length > most && (
                        <Button
                          variant="ghost"
                          size="xs"
                          aria-expanded={isOpen}
                          className="mt-1 w-full justify-start"
                          onClick={() =>
                            useShownRows.getState().show(key, isOpen ? undefined : rows.length)
                          }
                        >
                          {isOpen
                            ? t("databases.view.fewer")
                            : t("databases.view.moreOnDay", { count: rows.length - shown.length })}
                          <span className="sr-only">
                            {" "}
                            {t("databases.view.on", { day: longDay(day) })}
                          </span>
                        </Button>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      <WithoutDay {...props} />
    </div>
  );
}

const DayNumber = ({ day, today, isOutside }: { day: Day; today: Day; isOutside: boolean }) => (
  <time
    dateTime={day}
    aria-current={day === today ? "date" : undefined}
    className={cn(
      "flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs tabular-nums",
      isOutside && "text-muted-foreground",
      day === today && "bg-primary font-semibold text-primary-foreground",
    )}
  >
    {Number(day.slice(8))}
  </time>
);

/** Whether a bar goes over this day. */
const isOn =
  (day: Day) =>
  ({ from, to }: CalendarBar<Page>) =>
    from <= day && to >= day;

const barHeight = "h-7 touch:h-11";
const barMark = (bar: CalendarBar<Page>) => ({ "data-bar-from": bar.from, "data-bar-to": bar.to });

/** The day that is under the pointer, where a bar may lie over that of its own `day`. */
export function dayUnder({ target, clientX }: PointerEvent, day: Day): Day {
  const bar = target instanceof Element ? target.closest<HTMLElement>("[data-bar-from]") : null;
  if (!bar) return day;
  const [from, to] = [bar.dataset["barFrom"]!, bar.dataset["barTo"]!];
  const { left, width } = bar.getBoundingClientRect();
  const days = daysIn({ from, to });
  const nth = Math.floor(((clientX - left) / width) * days);
  return addDays(from, Math.min(days - 1, Math.max(0, nth)));
}

/** A row over several days, or as much of it as is in its week. The whole bar opens it, but for its "…". */
export function BarRow({
  bar,
  facts,
  colour,
  properties,
  moves,
  isSettable,
}: Pick<MonthProps, "properties" | "moves"> & {
  bar: CalendarBar<Page>;
  facts: string[];
  colour: RowColour | null;
  /** Whether its days can be changed. */
  isSettable: boolean;
}) {
  const { row, from, to, isFromBefore, goesOn } = bar;
  const days = daysIn({ from, to });
  return (
    <li
      {...rowMark(row.id)}
      {...barMark(bar)}
      {...moves.source(row.id, (event) => dayUnder(event, from))}
      onKeyDown={moves.onKeyDown(row.id)}
      // Over the edges between the days, and as far into the last one as it begins in the first.
      style={{ width: `calc(${days * 100}% + ${days - 1} * (0.5rem + 1px))` }}
      className={cn(
        "group/row relative z-10 flex items-center rounded-md shadow-card",
        barHeight,
        colour
          ? ["bg-popover", colouredCard[colour]] // The edges between the days don't show through its fill.
          : "bg-background bg-linear-to-r from-chosen to-chosen",
        isFromBefore && "rounded-l-none",
        goesOn && "rounded-r-none",
        moves.isDragged(row.id) && "opacity-50",
      )}
    >
      <RowLink
        row={row}
        as="card"
        title={[pageTitle(row), ...facts].join(", ")}
        className="flex h-full min-w-0 flex-1 items-center gap-1.5 px-2 text-xs outline-none after:absolute after:inset-0 after:rounded-md hover:after:bg-accent focus-visible:after:ring-2 focus-visible:after:ring-ring"
      >
        {row.icon && <Emoji>{row.icon}</Emoji>}
        <span className="truncate font-medium text-strong">{pageTitle(row)}</span>
        {facts.length > 0 && (
          <span className="truncate text-2xs text-muted-foreground">{facts.join(", ")}</span>
        )}
      </RowLink>
      <span className="relative z-10 flex shrink-0 items-center gap-1 pr-1">
        <RowButtons
          row={row}
          properties={properties}
          onPressed={moves.onPressed(row.id)}
          className="flex-nowrap opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100"
        />
        <RowMenu row={row} days={moves.items(row)} size="icon-xs" />
      </span>
      {isSettable && !goesOn && <EndOfRow {...{ row, moves }} />}
    </li>
  );
}

/** The edge by which a row is drawn out to another last day. Keys and "…" do the same. */
export const EndOfRow = ({ row, moves }: Pick<MonthProps, "moves"> & { row: Page }) => (
  <span
    aria-hidden
    data-row-end=""
    {...moves.endSource(row.id)}
    className="absolute inset-y-0 right-0 z-20 w-2 cursor-ew-resize touch:hidden"
  />
);

/** All of it opens the row, but for its "…". */
function DayRow({
  row,
  facts,
  colour,
  properties,
  moves,
  isSettable,
}: Pick<MonthProps, "properties" | "moves"> & {
  row: Page;
  isSettable: boolean;
  facts: string[];
  colour: RowColour | null;
}) {
  const isOnlyRead = use(OnlyToRead);
  return (
    <li
      {...rowMark(row.id)}
      {...moves.source(row.id)}
      onKeyDown={moves.onKeyDown(row.id)}
      className={cn(
        "group/row relative flex flex-wrap items-center rounded-md bg-popover shadow-card touch:min-h-11",
        colour && colouredCard[colour],
        moves.isDragged(row.id) && "opacity-50",
      )}
    >
      <RowLink
        row={row}
        as="card"
        title={[pageTitle(row), ...facts].join(", ")}
        className={cn(
          "flex min-w-0 flex-1 flex-col px-1.5 py-1.5 outline-none after:absolute after:inset-0 after:rounded-md hover:after:bg-accent focus-visible:after:ring-2 focus-visible:after:ring-ring",
          // The words make room for "…" while it shows; a thumb's has its own beside them.
          !isOnlyRead &&
            "group-focus-within/row:pr-8 group-hover/row:pr-8 group-has-data-[state=open]/row:pr-8 touch:pr-0!",
        )}
      >
        <span className="flex items-baseline gap-1 text-xs font-medium text-strong">
          {row.icon && <Emoji>{row.icon}</Emoji>}
          <span className="truncate">{pageTitle(row)}</span>
        </span>
        {facts.length > 0 && (
          <span className="truncate text-2xs text-muted-foreground">{facts.join(", ")}</span>
        )}
      </RowLink>
      <span className="absolute top-1 right-1 z-10 touch:static">
        <RowMenu row={row} days={moves.items(row)} size="icon-xs" />
      </span>
      <RowButtons
        row={row}
        properties={properties}
        onPressed={moves.onPressed(row.id)}
        className="basis-full px-1.5 pb-1.5"
      />
      {!isOnlyRead && isSettable && <EndOfRow {...{ row, moves }} />}
    </li>
  );
}
