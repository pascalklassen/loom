// A View as a calendar: a month of days, in weeks as the person has them, each with its rows. Three show, and
// "2 more" opens the day. Where there is no room for rows on the days, that is
// one-month.tsx. The rows without a day are counted under either, and listed on a press.

import { pageTitle, type Day, type Page, type RowColour } from "@loom/contract";
import { longDay, rowsByDay } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { ledBy, monthName, monthsOn, weekdays, weeksOf } from "@loom/ui/lib/month";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { use, useLayoutEffect, useRef } from "react";
import { Emoji } from "../pages/page-icon.tsx";
import { pageLink } from "../shell/links.ts";
import { TodayButton, WithoutDay, type CalendarProps, type MonthProps } from "./month-parts.tsx";
import { NewRowTitle, titleMark } from "./new-row.tsx";
import { OneMonth } from "./one-month.tsx";
import { OnlyToRead } from "./only-to-read.ts";
import { RowButtons } from "./row-buttons.tsx";
import { colouredCard } from "./row-colours.ts";
import { useRowFacts } from "./row-facts.ts";
import { RowMenu } from "./row-menu.tsx";
import { useShownRows } from "./shown-rows.ts";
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

export function ViewCalendar(props: CalendarProps) {
  const { viewId, on, rows, valuesOf, today, stay, letGo, narrow } = props;
  const at = useShownRows((state) => state.day[viewId]) ?? today;
  const goTo = (day: Day) => useShownRows.getState().goTo(viewId, day);
  const byDay = rowsByDay(rows, { on, valuesOf });
  const moves = useDayMoves({
    on,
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
  } = props;
  const factsOf = useRowFacts(props);
  const shortly = weekdays("short");
  const opened = useShownRows((state) => state.most);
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
          {weeksOf(at).map((week) => (
            <tr key={week[0]}>
              {week.map((day) => {
                const rows = byDay.days.get(day) ?? [];
                const key = `${viewId}:${day}`;
                const isOpen = opened[key] !== undefined;
                const shown = rows.filter(
                  ({ id }, index) => isOpen || index < onADay || id === staying,
                );
                const newRow = naming?.day === day ? naming : null;
                return (
                  <td
                    key={day}
                    {...moves.target(day)}
                    className="group/day h-28 border p-1 align-top data-over:bg-chosen"
                  >
                    <div className="flex min-h-6 items-center">
                      <DayNumber day={day} today={today} isOutside={monthOf(day) !== monthOf(at)} />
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
                    {(shown.length > 0 || newRow) && (
                      <ul aria-label={longDay(day)} className="mt-1 flex flex-col gap-1.5">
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
                          />
                        ))}
                      </ul>
                    )}
                    {rows.length > onADay && (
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
          ))}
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

/** All of it opens the row, but for its "…". */
function DayRow({
  row,
  facts,
  colour,
  properties,
  moves,
}: Pick<MonthProps, "properties" | "moves"> & {
  row: Page;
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
      <Link
        {...pageLink(row)}
        {...titleMark(row.id)}
        title={[pageTitle(row), ...facts].join(", ")}
        // The row is dragged, not the way to its page.
        draggable={false}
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
      </Link>
      <span className="absolute top-1 right-1 z-10 touch:static">
        <RowMenu row={row} days={moves.items(row)} size="icon-xs" />
      </span>
      <RowButtons
        row={row}
        properties={properties}
        onPressed={moves.onPressed(row.id)}
        className="basis-full px-1.5 pb-1.5"
      />
    </li>
  );
}
