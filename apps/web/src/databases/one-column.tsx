// A board where there is room for one column only: that one is a list, and the others are
// pills on top. A press on a card's value moves it to another.

import { noValueColumn } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { useEffect } from "react";
import { isNewIn } from "./new-row.tsx";
import { RowBars } from "./row-bars.tsx";
import { RowButtons } from "./row-buttons.tsx";
import { useFactsAndBars } from "./row-facts.ts";
import { RowMenu } from "./row-menu.tsx";
import { ShowMoreRows } from "./show-more-rows.tsx";
import { useShownRows } from "./shown-rows.ts";
import { cardsAtOnce, cardsOf } from "./use-board-columns.ts";
import { columnMark } from "./use-card-moves.ts";
import { RowValue } from "./values/row-value.tsx";
import { goesBy, type BoardProps } from "./view-board.tsx";
import { ListRow, NewListRow } from "./view-list.tsx";

/** One less than in a list: the value that moves it stands beside them. */
const factsShown = 2;

export function OneColumn({
  columns: { all, picked },
  moves,
  by,
  properties,
  valuesOf,
  waits,
  colourOf,
  unsure,
  today,
  naming,
  view,
  setUp,
}: BoardProps & {
  /** Opens the panel of the columns' Property. */
  setUp: (at: HTMLElement) => void;
}) {
  const saysOf = useFactsAndBars({ properties, valuesOf, waits, today }, factsShown);
  const { pick } = useShownRows.getState();
  const pickedId = picked?.id;
  // It goes on showing when its last card goes. Before the cards are known none is the first with some.
  useEffect(() => {
    if (pickedId && !unsure) useShownRows.getState().pick(view.id, pickedId);
  }, [view.id, pickedId, unsure]);
  if (!picked) return null;
  const newRow = isNewIn(naming, picked);
  return (
    <div className="relative flex flex-col">
      <div role="group" aria-label={by.name} className="flex flex-wrap gap-0.5 pb-2">
        {all.map((column) => (
          <Button
            key={column.id}
            variant="pill"
            size="pill"
            {...columnMark(column.id)}
            {...moves.target(column)}
            aria-pressed={column === picked}
            title={column.name}
            data-over={moves.isOver(column.id) || undefined}
            className="max-w-56"
            onClick={() => pick(view.id, column.id)}
          >
            <span className="truncate">{column.name}</span>
            {!unsure && (
              <span className="font-normal text-muted-foreground tabular-nums">
                {column.rows.length}
              </span>
            )}
          </Button>
        ))}
      </div>
      {(picked.shown.length > 0 || newRow) && (
        <ul aria-label={picked.name} className="flex flex-col border-t" {...moves.target(picked)}>
          {newRow && <NewListRow naming={newRow} />}
          {picked.shown.map((row) => {
            const { facts, bars } = saysOf(row.id);
            return (
              <ListRow
                key={row.id}
                row={row}
                facts={facts}
                bars={<RowBars properties={bars} values={valuesOf(row.id)} today={today} />}
                colour={colourOf(row.id)}
                isDragged={moves.isDragged(row.id)}
                line={moves.lineAt(row.id)}
                {...moves.source(row.id)}
                onKeyDown={moves.onKeyDown(row.id)}
              >
                {/* One over the other, or little room is left for the title. */}
                <span className="flex max-w-36 shrink-0 flex-col items-end">
                  <span className="flex max-w-full">
                    <RowValue
                      row={row}
                      property={by}
                      value={valuesOf(row.id)[by.id]}
                      today={today}
                      empty={t("databases.without", { property: by.name })}
                      setUp={setUp}
                      onKept={(value) => moves.goes(row.id, String(value ?? noValueColumn))}
                    />
                  </span>
                  <RowButtons
                    row={row}
                    properties={properties}
                    onPressed={goesBy(row, { by, moves })}
                    className="justify-end pr-1 pb-1"
                  />
                </span>
                <RowMenu row={row} order={moves} into={moves.into(row.id)} />
              </ListRow>
            );
          })}
        </ul>
      )}
      {/* Where no column has any, the View says why. */}
      {picked.rows.length === 0 && !newRow && all.some(({ rows }) => rows.length > 0) && (
        <p className="py-3 text-row text-muted-foreground">
          {t("databases.view.nothingIn", { group: picked.name })}
        </p>
      )}
      <ShowMoreRows of={cardsOf(view.id, picked.id)} hidden={picked.hidden} atOnce={cardsAtOnce} />
    </div>
  );
}
