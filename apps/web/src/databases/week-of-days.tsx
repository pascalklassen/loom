// A week of a calendar, a line of its month or the one that a week shows over its hours: its
// days with their numbers and their rows. Three show, and "2 more" opens the day. One over
// several days is a bar across them, above the others.

import { firstDay, pageTitle, type Day, type Page, type RowColour } from "@loom/contract";
import {
  addDays,
  barsIn,
  daysIn,
  hasHours,
  isDaySettable,
  isOverDays,
  longDay,
  type CalendarBar,
} from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { GlidingItems } from "@loom/ui/components/gliding";
import { cn } from "@loom/ui/lib/class-names";
import { ledBy, weekdays } from "@loom/ui/lib/month";
import { Plus } from "lucide-react";
import { use, useLayoutEffect, useRef, type PointerEvent, type KeyboardEvent } from "react";
import { RowIcon } from "../pages/page-icon.tsx";
import type { MonthProps } from "./month-parts.tsx";
import { NewRowTitle } from "./new-row.tsx";
import { OnlyToRead } from "./only-to-read.ts";
import { RowButtons } from "./row-buttons.tsx";
import { colouredCard } from "./row-colours.ts";
import { useFactsOfADay } from "./row-facts.ts";
import { RowLink } from "./row-link.tsx";
import { RowMenu } from "./row-menu.tsx";
import { useAskedRows, useShownRows } from "./shown-rows.ts";
import { dayMark, markOf } from "./use-day-moves.tsx";
import { rowMark } from "./use-staying-row.ts";

/** How many rows of a day show until it is opened. */
const onADay = 3;
const monthOf = (day: Day) => day.slice(0, 7);

/** The days of one week or more, each with its number, its "+" and its rows. */
export function WeeksOfDays({
  weeks,
  label,
  isOverHours = false,
  ...props
}: Omit<MonthProps, "label"> & {
  weeks: readonly (readonly Day[])[];
  /** What the days are together. */
  label: string;
  /** Their hours stand under them, with the rows that have a time. */
  isOverHours?: boolean;
}) {
  const { at, goTo, whole, on, valuesOf } = props;
  const shortly = weekdays("short");
  const goingOver = [...whole.days.values()]
    .flat()
    .filter(({ id }) => isOverDays(valuesOf(id)[on.id]));
  // A key may lead to a day of a month that has yet to show.
  const led = useRef(false);
  useLayoutEffect(() => {
    if (led.current) markOf(at)?.focus();
    led.current = false;
  }, [at]);
  const ledFrom = (day: Day) => (event: KeyboardEvent) => {
    const next = event.altKey ? undefined : ledBy(event.key, day);
    if (!next) return;
    event.preventDefault();
    led.current = true;
    goTo(next);
  };
  return (
    <table aria-label={label} className="w-full table-fixed border-collapse">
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
        {weeks.map((week) => (
          <Week key={week[0]} {...props} {...{ week, goingOver, ledFrom, isOverHours }} />
        ))}
      </tbody>
    </table>
  );
}

function Week({
  week,
  goingOver,
  ledFrom,
  isOverHours,
  ...props
}: Omit<MonthProps, "label"> & {
  week: readonly Day[];
  /** The rows over several days. */
  goingOver: readonly Page[];
  ledFrom: (day: Day) => (event: KeyboardEvent) => void;
  isOverHours: boolean;
}) {
  const {
    viewId,
    at,
    whole,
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
  const opened = useAskedRows();
  const target = isOverHours ? moves.wholeDayTarget : moves.target;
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
          ...(whole.days.get(day) ?? []).filter((row) => !goingOver.includes(row)),
        ];
        const key = `${viewId}:${day}`;
        const isOpen = opened(key) !== undefined;
        const most = onADay - taken;
        const shown = rows.filter(({ id }, index) => isOpen || index < most || id === staying);
        const newRow =
          naming && firstDay(naming.day) === day && !(isOverHours && hasHours(naming.day))
            ? naming
            : null;
        return (
          <td
            key={day}
            {...target(day, (event) => dayUnder(event, day))}
            className={cn(
              "group/day border p-1 align-top data-over:bg-chosen",
              isOverHours ? "h-14" : "h-28",
            )}
          >
            <div className="flex min-h-6 items-center">
              <DayNumber
                day={day}
                today={today}
                isOutside={!isOverHours && monthOf(day) !== monthOf(at)}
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
                    onKeyDown={ledFrom(day)}
                  >
                    <Plus />
                  </Button>
                </span>
              )}
            </div>
            {(taken > 0 || shown.length > 0 || newRow) && (
              <GlidingItems>
                <ul aria-label={longDay(day)} className="mt-1 flex flex-col gap-1.5">
                  {Array.from({ length: taken }, (_, lane) => {
                    const bar = over.find((each) => each.lane === lane && each.from === day);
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
              </GlidingItems>
            )}
            {rows.length > most && (
              <Button
                variant="ghost"
                size="xs"
                aria-expanded={isOpen}
                className="mt-1 w-full justify-start"
                onClick={() => useShownRows.getState().show(key, isOpen ? undefined : rows.length)}
              >
                {isOpen
                  ? t("databases.view.fewer")
                  : t("databases.view.moreOnDay", { count: rows.length - shown.length })}
                <span className="sr-only"> {t("databases.view.on", { day: longDay(day) })}</span>
              </Button>
            )}
          </td>
        );
      })}
    </tr>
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
        {row.icon && <RowIcon icon={row.icon} />}
        <span className="max-w-full shrink-0 truncate font-medium text-strong">
          {pageTitle(row)}
        </span>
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
          {row.icon && <RowIcon icon={row.icon} />}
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
