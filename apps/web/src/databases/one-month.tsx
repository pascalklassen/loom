// A calendar where there is no room for rows on the days: the date picker's month, with a
// mark on each day that has any, and under it the rows of the day that is picked.

import { longDay, rowsOnDays } from "@loom/databases";
import { inFigures, t } from "@loom/language";
import { Calendar } from "@loom/ui/components/calendar";
import { weeksOf } from "@loom/ui/lib/month";
import { TodayButton, WithoutDay, type MonthProps } from "./month-parts.tsx";
import { RowButtons } from "./row-buttons.tsx";
import { useFactsOfADay } from "./row-facts.ts";
import { RowMenu } from "./row-menu.tsx";
import { ListRow, NewListRow } from "./view-list.tsx";

/** As in any list. */
const factsShown = 3;

export function OneMonth(props: MonthProps) {
  const { label, at, goTo, byDay, moves, today, naming, unsure, properties, colourOf } = props;
  const factsOf = useFactsOfADay(props);
  const weeks = weeksOf(at);
  const stretch = { from: weeks[0]![0]!, to: weeks.at(-1)![6]! };
  const onDays = rowsOnDays(byDay, { ...props, stretch });
  const rows = onDays.get(at) ?? [];
  const newRow = naming?.day === at ? naming : null;
  return (
    <div role="region" aria-label={label} className="relative flex flex-col">
      <Calendar
        value={at}
        today={today}
        at={at}
        onAt={goTo}
        onPick={goTo}
        marks={(day) => {
          const there = onDays.get(day);
          return there
            ? t("databases.rows", { count: there.length, number: inFigures(there.length) })
            : null;
        }}
        target={moves.target}
        action={<TodayButton onClick={() => goTo(today)} />}
      />
      <p className="pt-4 pb-1.5 font-medium text-strong">{longDay(at)}</p>
      {rows.length > 0 || newRow ? (
        <ul aria-label={longDay(at)} className="flex flex-col border-t">
          {newRow && <NewListRow naming={newRow} />}
          {rows.map((row) => (
            <ListRow
              key={row.id}
              row={row}
              facts={factsOf(row.id).slice(0, factsShown)}
              colour={colourOf(row.id)}
              isDragged={moves.isDragged(row.id)}
              line={null}
              {...moves.source(row.id)}
              onKeyDown={moves.onKeyDown(row.id)}
            >
              <RowButtons
                row={row}
                properties={properties}
                onPressed={moves.onPressed(row.id)}
                className="max-w-1/2 justify-end"
              />
              <RowMenu row={row} days={moves.items(row)} />
            </ListRow>
          ))}
        </ul>
      ) : (
        !unsure && (
          <p className="text-row text-muted-foreground">{t("databases.view.nothingThatDay")}</p>
        )
      )}
      <WithoutDay {...props} />
    </div>
  );
}
