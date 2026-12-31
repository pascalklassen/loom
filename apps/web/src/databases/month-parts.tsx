// What a calendar has with and without room for rows on its days: the button back to today,
// and under the month the rows without a day.

import { type CalendarStep, type Day, type Page, type Property } from "@loom/contract";
import { isDaySettable, type RowsByDay } from "@loom/databases";
import { inFigures, t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Fold } from "@loom/ui/components/fold";
import { cn } from "@loom/ui/lib/class-names";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { RowButtons } from "./row-buttons.tsx";
import { useRowFacts } from "./row-facts.ts";
import { RowMenu } from "./row-menu.tsx";
import { ShowMoreRows } from "./show-more-rows.tsx";
import { useAskedRows, useShownRows } from "./shown-rows.ts";
import { dayMark, type DayMoves } from "./use-day-moves.tsx";
import type { useStayingRow } from "./use-staying-row.ts";
import type { ShownRows } from "./view-frame.tsx";
import { ListRow, NewListRow } from "./view-list.tsx";

/** How many of the rows without a day show at first, and how many more each time. */
const withoutAtOnce = 10;

export interface CalendarProps
  extends
    Omit<ShownRows, "order">,
    Pick<ReturnType<typeof useStayingRow>, "stay" | "letGo" | "staying"> {
  viewId: string;
  /** Where its days come from. */
  on: Property;
  /** Starts a new row on this day; null where none can be made on one. */
  startOn: ((day: Day, from: HTMLElement) => void) | null;
  narrow: boolean;
  /** How much of it shows. */
  step: CalendarStep;
}

/** What a month and a week draw. */
export interface MonthProps extends CalendarProps {
  /** The day it is at: its month or its week shows, and where that is narrow its rows. */
  at: Day;
  goTo: (day: Day) => void;
  byDay: RowsByDay<Page>;
  /** Those of them that aren't at their hours in a week: in a month that is all of them. */
  whole: RowsByDay<Page>;
  moves: DayMoves;
}

export const TodayButton = ({ onClick }: { onClick: () => void }) => (
  <Button variant="ghost" size="sm" onClick={onClick}>
    {t("databases.view.today")}
  </Button>
);

interface Way {
  label: string;
  run: () => void;
}
/** What shows, by its name, with the ways to what is before and after it and back to today. */
export const StretchShown = ({
  name,
  before,
  after,
  goToToday,
  className,
}: {
  name: string;
  before: Way;
  after: Way;
  goToToday: () => void;
  /** Layout classes only. */
  className?: string | undefined;
}) => (
  <div className={cn("flex items-center gap-0.5 pb-1.5", className)}>
    <span aria-live="polite" className="mr-1.5 font-medium text-strong">
      {name}
    </span>
    <Button variant="ghost" size="icon-sm" aria-label={before.label} onClick={before.run}>
      <ChevronLeft />
    </Button>
    <Button variant="ghost" size="icon-sm" aria-label={after.label} onClick={after.run}>
      <ChevronRight />
    </Button>
    <TodayButton onClick={goToToday} />
  </div>
);

/** How many rows have no day, and on a press which. Dropped on it, a row has none any more. */
export function WithoutDay({
  viewId,
  on,
  byDay: { none },
  moves,
  naming,
  staying,
  narrow,
  ...shown
}: Omit<MonthProps, "whole" | "step">) {
  const factsOf = useRowFacts(shown);
  const key = `${viewId}:none`;
  const most = useAskedRows()(key);
  const newRow = naming?.day === null ? naming : null;
  if (none.length === 0 && !newRow) return null;
  const isOpen = most !== undefined;
  const shows = ({ id }: Page, index: number) => isOpen && (index < most || id === staying);
  const rows = none.filter(shows);
  return (
    <div
      {...(isDaySettable(on) && moves.target(null))}
      className="mt-2 flex flex-col rounded-lg data-over:bg-chosen"
    >
      {none.length > 0 && (
        <Button
          variant="ghost"
          size="sm"
          {...dayMark(null)}
          data-on-paper=""
          aria-expanded={isOpen}
          className={cn("self-start", narrow && "-ml-2.5 touch:-ml-3.5")}
          onClick={() => useShownRows.getState().show(key, isOpen ? undefined : withoutAtOnce)}
        >
          <ChevronRight className={cn("transition-transform", isOpen && "rotate-90")} />
          {t("databases.view.rowsWithoutDay", {
            count: none.length,
            number: inFigures(none.length),
          })}
        </Button>
      )}
      <Fold open={rows.length > 0 || newRow !== null} className="flex flex-col">
        <ul
          aria-label={t("databases.view.withoutDay")}
          className={cn("mt-1 flex flex-col border-t", !narrow && "mx-2")}
        >
          {newRow && <NewListRow naming={newRow} />}
          {rows.map((row) => (
            <ListRow
              key={row.id}
              row={row}
              facts={factsOf(row.id)}
              colour={shown.colourOf(row.id)}
              isDragged={moves.isDragged(row.id)}
              line={null}
              {...moves.source(row.id)}
              onKeyDown={moves.onKeyDown(row.id)}
            >
              <RowButtons
                row={row}
                properties={shown.properties}
                onPressed={moves.onPressed(row.id)}
                className="max-w-1/2 justify-end"
              />
              <RowMenu row={row} days={moves.items(row)} />
            </ListRow>
          ))}
        </ul>
        {isOpen && (
          <ShowMoreRows
            of={key}
            hidden={none.filter((row, index) => !shows(row, index)).map(({ id }) => id)}
            atOnce={withoutAtOnce}
            inLine={narrow}
          />
        )}
      </Fold>
    </div>
  );
}
