// A month of days to pick one from. A day is its date, "2026-12-28",
// without a time or a zone. It knows no clock: which day is today is told. Loom uses
// it for a Date of a Database (apps/web/src/databases/values), and for a View that is a
// calendar where there is no room for its rows on the days (one-month.tsx there).

import { t } from "@loom/language";
import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { inFull, ledBy, monthName, monthsOn, weekdays, weeksOf } from "@loom/ui/lib/month";

interface CalendarHandle {
  /** Puts the focus on the day it is at. */
  enter: () => void;
}

type DropTarget = Pick<React.ComponentProps<"td">, "onDragOver" | "onDragLeave" | "onDrop"> & {
  "data-over"?: true | undefined;
};

interface CalendarProps {
  /** The day that is picked. */
  value: string | null;
  /** The last day of what begins on that one. */
  until?: string | null;
  today: string;
  /** The day it is at: its month shows, and the arrows go on from it. */
  at: string;
  onAt: (day: string) => void;
  onPick: (day: string) => void;
  /** What is on a day, in words: it has a mark then. */
  marks?: (day: string) => string | null;
  /** For what is dropped on a day; `data-over` while it would go there. */
  target?: (day: string) => DropTarget;
  /** Stands before the two buttons for the months. */
  action?: React.ReactNode;
  ref?: React.Ref<CalendarHandle>;
  /** Layout classes only. */
  className?: string;
}

function Calendar({
  value,
  until = null,
  today,
  at,
  onAt,
  onPick,
  marks,
  target,
  action,
  ref,
  className,
}: CalendarProps) {
  const days = React.useRef<HTMLTableElement>(null);
  const enter = () => days.current?.querySelector<HTMLElement>("[tabindex='0']")?.focus();
  React.useImperativeHandle(ref, () => ({ enter }), []);
  // A key may lead to a day of a month that has yet to show.
  const led = React.useRef(false);
  React.useLayoutEffect(() => {
    if (led.current) enter();
    led.current = false;
  }, [at]);
  const month = monthName(at);
  return (
    <div data-slot="calendar" className={cn("flex flex-col", className)}>
      <div className="flex items-center pl-1.5 font-medium text-strong">
        <span aria-live="polite" className="flex-1">
          {month}
        </span>
        {action}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("ui.monthBefore")}
          onClick={() => onAt(monthsOn(at, -1))}
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("ui.monthAfter")}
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
            {weekdays().map((name) => (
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
              {week.map((day) => {
                const mark = marks?.(day);
                const isPicked = day === value || day === until;
                const isBetween = value && until && day > value && day < until;
                return (
                  <td key={day} {...target?.(day)} className="group/day p-0">
                    <button
                      type="button"
                      tabIndex={day === at ? 0 : -1}
                      aria-label={mark ? `${inFull(day)}, ${mark}` : inFull(day)}
                      aria-current={day === today ? "date" : undefined}
                      aria-pressed={isPicked}
                      onClick={() => onPick(day)}
                      className={cn(
                        "relative h-8 w-full rounded-lg tabular-nums outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring group-data-over/day:ring-2 group-data-over/day:ring-strong touch:min-h-11",
                        !day.startsWith(at.slice(0, 7)) && "text-muted-foreground",
                        day === today && "font-semibold text-strong ring-1 ring-input ring-inset",
                        isBetween && "rounded-none bg-chosen text-chosen-foreground",
                        isPicked && "bg-primary text-primary-foreground hover:bg-primary-hover",
                      )}
                    >
                      {Number(day.slice(8))}
                      {mark && (
                        <span
                          aria-hidden
                          className="absolute inset-x-0 bottom-1 mx-auto size-1 rounded-full bg-current"
                        />
                      )}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export { Calendar, type CalendarHandle, type CalendarProps };
