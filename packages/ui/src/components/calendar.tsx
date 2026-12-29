// A month of days to pick one from, Monday first. A day is its date, "2026-12-28",
// without a time or a zone. It knows no clock: which day is today is told. Loom uses
// it for a Date of a Database (apps/web/src/databases/values).

import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";

const weekdays = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

const dateOf = (day: string) => new Date(`${day}T00:00:00Z`);
const dayOf = (date: Date) => date.toISOString().slice(0, 10);
const daysOn = (day: string, by: number) => {
  const date = dateOf(day);
  date.setUTCDate(date.getUTCDate() + by);
  return dayOf(date);
};
/** The same day of another month, or that month's last where it has no such day. */
const monthsOn = (day: string, by: number) => {
  const first = dateOf(`${day.slice(0, 7)}-01`);
  first.setUTCMonth(first.getUTCMonth() + by + 1, 0);
  const last = first.getUTCDate();
  first.setUTCDate(Math.min(Number(day.slice(8)), last));
  return dayOf(first);
};
const sinceMonday = (day: string) => (dateOf(day).getUTCDay() + 6) % 7;

const monthFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  month: "long",
  year: "numeric",
});
/** "Monday, 28 December 2026" */
const inFull = (day: string) =>
  `${weekdays[sinceMonday(day)]}, ${Number(day.slice(8))} ${monthFormat.format(dateOf(day))}`;

/** The whole weeks that hold a day's month. */
function weeksOf(day: string): string[][] {
  const month = day.slice(0, 7);
  const first = `${month}-01`;
  const start = daysOn(first, -sinceMonday(first));
  return [0, 1, 2, 3, 4, 5]
    .map((week) => weekdays.map((_, index) => daysOn(start, week * 7 + index)))
    .filter((week) => week.some((each) => each.startsWith(month)));
}

/** Where a key leads from a day; undefined for any other key. */
function ledBy(key: string, at: string): string | undefined {
  switch (key) {
    case "ArrowLeft":
      return daysOn(at, -1);
    case "ArrowRight":
      return daysOn(at, 1);
    case "ArrowUp":
      return daysOn(at, -7);
    case "ArrowDown":
      return daysOn(at, 7);
    case "Home":
      return daysOn(at, -sinceMonday(at));
    case "End":
      return daysOn(at, 6 - sinceMonday(at));
    case "PageUp":
      return monthsOn(at, -1);
    case "PageDown":
      return monthsOn(at, 1);
  }
  return undefined;
}

interface CalendarHandle {
  /** Puts the focus on the day it is at. */
  enter: () => void;
}

interface CalendarProps {
  /** The day that is picked. */
  value: string | null;
  today: string;
  /** The day it is at: its month shows, and the arrows go on from it. */
  at: string;
  onAt: (day: string) => void;
  onPick: (day: string) => void;
  ref?: React.Ref<CalendarHandle>;
  /** Layout classes only. */
  className?: string;
}

function Calendar({ value, today, at, onAt, onPick, ref, className }: CalendarProps) {
  const days = React.useRef<HTMLTableElement>(null);
  const enter = () => days.current?.querySelector<HTMLElement>("[tabindex='0']")?.focus();
  React.useImperativeHandle(ref, () => ({ enter }), []);
  // A key may lead to a day of a month that has yet to show.
  const led = React.useRef(false);
  React.useLayoutEffect(() => {
    if (led.current) enter();
    led.current = false;
  }, [at]);
  const month = monthFormat.format(dateOf(at));
  return (
    <div data-slot="calendar" className={cn("flex flex-col", className)}>
      <div className="flex items-center pl-1.5 font-medium text-strong">
        <span aria-live="polite" className="flex-1">
          {month}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="The month before"
          onClick={() => onAt(monthsOn(at, -1))}
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="The month after"
          onClick={() => onAt(monthsOn(at, 1))}
        >
          <ChevronRight />
        </Button>
      </div>
      <table
        ref={days}
        aria-label={month}
        className="w-full table-fixed text-center"
        onKeyDown={(event) => {
          const next = ledBy(event.key, at);
          if (!next) return;
          event.preventDefault();
          led.current = true;
          onAt(next);
        }}
      >
        <thead>
          <tr>
            {weekdays.map((name) => (
              <th
                key={name}
                scope="col"
                abbr={name}
                className="h-7 text-2xs font-normal text-muted-foreground"
              >
                {name.slice(0, 2)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeksOf(at).map((week) => (
            <tr key={week[0]}>
              {week.map((day) => (
                <td key={day} className="p-0">
                  <button
                    type="button"
                    tabIndex={day === at ? 0 : -1}
                    aria-label={inFull(day)}
                    aria-current={day === today ? "date" : undefined}
                    aria-pressed={day === value}
                    onClick={() => onPick(day)}
                    className={cn(
                      "h-8 w-full rounded-lg tabular-nums outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11",
                      !day.startsWith(at.slice(0, 7)) && "text-muted-foreground",
                      day === at && "bg-accent",
                      day === today && "font-semibold text-strong ring-1 ring-input ring-inset",
                      day === value && "bg-primary text-primary-foreground hover:bg-primary/80",
                    )}
                  >
                    {Number(day.slice(8))}
                  </button>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export { Calendar, type CalendarHandle, type CalendarProps };
