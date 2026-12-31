// A View as a calendar: a month of days, or a week of them with their hours. Where there is no
// room for rows on the days, that is one-month.tsx. The rows without a day are counted
// under any of them, and listed on a press.

import type { CalendarStep, Day } from "@loom/contract";
import { hasHours, rowsByDay, stepInWords, throughTheDay } from "@loom/databases";
import { t } from "@loom/language";
import { daysOn, monthName, monthsOn, weekOf, weeksOf } from "@loom/ui/lib/month";
import { besideHours, HoursOfDays } from "./hours-of-days.tsx";
import { StretchShown, WithoutDay, type CalendarProps, type MonthProps } from "./month-parts.tsx";
import { OneMonth } from "./one-month.tsx";
import { useShownRows } from "./shown-rows.ts";
import { useDayMoves } from "./use-day-moves.tsx";
import { WeeksOfDays } from "./week-of-days.tsx";

/** The day a View's calendar is at in this window: today, until the person goes elsewhere. */
export const dayAt = (viewId: string, today: Day): Day =>
  useShownRows.getState().day[viewId] ?? today;

/**
 * The day New starts a row on. `held` is what the row holds from its View or its Template.
 * Where one day's rows show it is that day, else today, or the first day of what shows.
 */
export function dayOfNew(
  held: Day | null,
  { at, today, narrow, step }: { at: Day; today: Day; narrow: boolean; step: CalendarStep },
): Day {
  if (narrow) return at;
  if (held !== null) return held;
  if (step === "week") return weekOf(at).includes(today) ? today : weekOf(at)[0]!;
  return monthOf(at) === monthOf(today) ? today : `${monthOf(at)}-01`;
}
const monthOf = (day: Day) => day.slice(0, 7);

export function ViewCalendar({ isSorted, ...props }: CalendarProps & { isSorted: boolean }) {
  const { step, viewId, on, rows, valuesOf, today, stay, letGo, narrow } = props;
  const at = useShownRows((state) => state.day[viewId]) ?? today;
  const goTo = (day: Day) => useShownRows.getState().goTo(viewId, day);
  const isWeek = step === "week";
  const inOrder = isSorted ? rows : throughTheDay(rows, { on, valuesOf });
  const byDay = rowsByDay(inOrder, { on, valuesOf });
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
      const shown = isWeek ? [weekOf(at)] : weeksOf(at);
      if (narrow || !shown.some((week) => week.includes(day))) goTo(day);
    },
    inHours: isWeek,
  });
  /** What stands at no hours. */
  const whole = isWeek
    ? rowsByDay(
        inOrder.filter(({ id }) => !hasHours(valuesOf(id)[on.id])),
        { on, valuesOf },
      )
    : byDay;
  const month: MonthProps = { ...props, at, goTo, byDay, whole, moves };
  const Whole = isWeek ? WholeWeek : WholeMonth;
  return (
    <>
      {narrow ? <OneMonth {...month} /> : <Whole {...month} />}
      {moves.panel}
    </>
  );
}

function WholeMonth(props: MonthProps) {
  const { label, at, goTo } = props;
  return (
    <div role="region" aria-label={label} className="relative flex flex-col">
      <StretchShown
        name={monthName(at)}
        before={{ label: t("databases.view.monthBefore"), run: () => goTo(monthsOn(at, -1)) }}
        after={{ label: t("databases.view.monthAfter"), run: () => goTo(monthsOn(at, 1)) }}
        goToToday={() => goTo(props.today)}
        className="pl-2"
      />
      <WeeksOfDays {...props} weeks={weeksOf(at)} label={monthName(at)} />
      <WithoutDay {...props} />
    </div>
  );
}

/** Whole days stand over the hours, which have the rows with a time. */
function WholeWeek(props: MonthProps) {
  const { label, at, goTo } = props;
  const week = weekOf(at);
  const name = stepInWords(week[0]!, "week");
  return (
    <div role="region" aria-label={label} className="relative flex flex-col">
      <StretchShown
        name={name}
        before={{ label: t("databases.view.weekBefore"), run: () => goTo(daysOn(at, -7)) }}
        after={{ label: t("databases.view.weekAfter"), run: () => goTo(daysOn(at, 7)) }}
        goToToday={() => goTo(props.today)}
        className="pl-2"
      />
      <div className={besideHours}>
        <WeeksOfDays {...props} weeks={[week]} label={name} isOverHours />
      </div>
      <HoursOfDays {...props} days={week} />
      <WithoutDay {...props} />
    </div>
  );
}
