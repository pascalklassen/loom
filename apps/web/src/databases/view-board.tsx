// A View as a board: a column for each value of a Status or a Choice, side by side, with
// the rows as cards. A column folds down to its name and count and still takes cards.
// Where there is room for one column only, that is one-column.tsx.

import {
  noValueColumn,
  pageTitle,
  type Page,
  type Property,
  type RowColour,
  type StoredValue,
} from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { resize, settled } from "@loom/ui/lib/motion";
import { FoldHorizontal, Plus } from "lucide-react";
import { use, useLayoutEffect, useRef, type ReactNode } from "react";
import { notText } from "../find/drawn-text.ts";
import { RowIcon } from "../pages/page-icon.tsx";
import { isNewIn, NewRowTitle } from "./new-row.tsx";
import { RowBars } from "./row-bars.tsx";
import { RowButtons } from "./row-buttons.tsx";
import { colouredCard } from "./row-colours.ts";
import { useFactsAndBars } from "./row-facts.ts";
import { RowLink } from "./row-link.tsx";
import { RowMenu } from "./row-menu.tsx";
import { ShowMoreRows } from "./show-more-rows.tsx";
import { useShownRows } from "./shown-rows.ts";
import { cardsAtOnce, cardsOf, type BoardColumns } from "./use-board-columns.ts";
import { columnMark, type CardMoves } from "./use-card-moves.ts";
import { DropLine, useFocusAfter } from "./use-drag-order.tsx";
import { RoomContext, upToPanelWithRing, useViewWidths } from "./use-room.ts";
import { rowMark } from "./use-staying-row.ts";
import { OptionTag } from "./values/option-tag.tsx";
import type { ViewHandle } from "./view-changes.ts";
import type { ShownRows } from "./view-frame.tsx";

/** What a board draws, wide or narrow. */
export interface BoardProps
  extends Omit<ShownRows, "rows" | "order">, Pick<ViewHandle, "view" | "change"> {
  columns: BoardColumns;
  moves: CardMoves;
  /** The Property its columns come from. */
  by: Property;
}

/** Keeps the focus with a card that a Button sends to another column. */
export const goesBy =
  ({ id }: Page, { by, moves }: Pick<BoardProps, "by" | "moves">) =>
  (values: Record<string, StoredValue | null>) => {
    if (by.id in values) moves.goes(id, String(values[by.id] ?? noValueColumn));
  };

export function ViewBoard({
  label,
  columns: { all },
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
  change,
  startIn,
}: BoardProps & {
  /** Starts a new card in this column; null where the Database takes no rows. */
  startIn: ((column: string, from: HTMLElement) => void) | null;
}) {
  const saysOf = useFactsAndBars({ properties, valuesOf, waits, today });
  const board = useRef<HTMLDivElement>(null);
  const focusAfter = useFocusAfter(view.folded);
  /** The column that is folded or unfolded, as wide as it was. */
  const before = useRef<{ id: string; width: number } | null>(null);
  useLayoutEffect(() => {
    if (!before.current) return;
    const { id, width } = before.current;
    const column = columnOf(board.current!, id);
    before.current = null;
    if (!column) return;
    settled(column);
    resize(column, "width", [width, column.getBoundingClientRect().width]);
  }, [view.folded]);
  const fold = (id: string, isFolded: boolean) => {
    const column = columnOf(board.current!, id);
    if (column) before.current = { id, width: column.getBoundingClientRect().width };
    focusAfter(() => board.current?.querySelector<HTMLElement>(`[data-board-column="${id}"]`));
    change({
      folded: isFolded ? [...view.folded, id] : view.folded.filter((each) => each !== id),
    });
  };
  const { cut, tell } = use(RoomContext);
  useViewWidths(board);
  const { aside, scrolled } = useShownRows.getState();
  useLayoutEffect(() => {
    board.current!.scrollLeft = aside[view.id] ?? 0;
    // Only as it appears.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [view.id]);

  return (
    <div
      ref={board}
      role="region"
      aria-label={label}
      // It scrolls by itself, so the keyboard has to reach it.
      tabIndex={0}
      onScroll={(event) => scrolled(view.id, event.currentTarget.scrollLeft)}
      // What only a screen reader reads is placed in it, or it would make the window scroll.
      className={cn(
        cut ? upToPanelWithRing : "relative",
        "-m-1 overflow-x-auto overscroll-x-contain rounded-xl p-1 pb-4 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
      )}
    >
      {/* As wide as ever, so that no column is narrower while part of them is under a panel. */}
      <div ref={tell} className="flex min-w-(--view-whole) items-start gap-3">
        {all.map((column) => {
          const { id, name, option, rows, shown, hidden } = column;
          const over = moves.isOver(id) ? "bg-chosen" : "bg-sidebar";
          if (column.isFolded) {
            return (
              <div
                key={id}
                {...moves.target(column)}
                data-column-frame=""
                className="shrink-0 self-stretch"
              >
                <button
                  type="button"
                  {...columnMark(id)}
                  aria-expanded={false}
                  title={t("shell.unfold", { title: name })}
                  onClick={() => fold(id, false)}
                  // Its text runs down, and so "px" is over and under it.
                  className={cn(
                    "flex min-h-36 w-9 items-center gap-2 rounded-xl px-3 font-medium text-muted-foreground outline-none [writing-mode:vertical-rl] hover:text-strong focus-visible:ring-2 focus-visible:ring-ring touch:w-11",
                    over,
                  )}
                >
                  <span className="max-h-64 truncate">{name}</span>
                  {!unsure && <Count of={rows} />}
                </button>
              </div>
            );
          }
          const newCard = isNewIn(naming, column);
          return (
            // It takes a card down to where the longest column ends.
            <div
              key={id}
              {...moves.target(column)}
              data-column-frame=""
              className="max-w-80 min-w-52 flex-1 paper:min-w-32 self-stretch touch:min-w-72"
            >
              <section aria-label={name} className={cn("group/column rounded-xl p-2", over)}>
                <div className="flex min-h-7 items-center gap-1.5 pl-1">
                  {option ? (
                    <OptionTag option={option} />
                  ) : (
                    <span className="truncate px-1 text-xs font-medium">{name}</span>
                  )}
                  {!unsure && <Count of={rows} />}
                  <span className="ml-auto flex opacity-0 group-focus-within/column:opacity-100 group-hover/column:opacity-100 touch:opacity-100">
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      {...columnMark(id)}
                      aria-label={t("shell.fold", { title: name })}
                      title={t("shell.fold", { title: name })}
                      onClick={() => fold(id, true)}
                    >
                      <FoldHorizontal />
                    </Button>
                    {startIn && (
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={t("shell.newIn", { place: name })}
                        title={t("shell.newIn", { place: name })}
                        onClick={(event) => startIn(id, event.currentTarget)}
                      >
                        <Plus />
                      </Button>
                    )}
                  </span>
                </div>
                <ul aria-label={name} className="mt-1 flex min-h-10 flex-col">
                  {newCard && (
                    <li className="py-1">
                      <div className="flex min-h-11 items-center rounded-lg bg-popover px-1 shadow-card">
                        <NewRowTitle naming={newCard} />
                      </div>
                    </li>
                  )}
                  {shown.map((row) => {
                    const { facts, bars } = saysOf(row.id);
                    return (
                      <Card
                        key={row.id}
                        row={row}
                        facts={facts}
                        bars={<RowBars properties={bars} values={valuesOf(row.id)} today={today} />}
                        colour={colourOf(row.id)}
                        properties={properties}
                        by={by}
                        moves={moves}
                      />
                    );
                  })}
                </ul>
                <ShowMoreRows
                  of={cardsOf(view.id, id)}
                  hidden={hidden}
                  atOnce={cardsAtOnce}
                  label={t("databases.view.in", { group: name })}
                />
              </section>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const columnOf = (board: HTMLElement, id: string) =>
  board
    .querySelector(`[data-board-column="${CSS.escape(id)}"]`)
    ?.closest<HTMLElement>("[data-column-frame]");

const Count = ({ of: { length } }: { of: readonly Page[] }) => (
  <span {...notText} className="text-xs font-normal text-muted-foreground tabular-nums">
    {" "}
    {length}
    <span className="sr-only"> {t("databases.view.countOfRows", { count: length })}</span>
  </span>
);

/** All of it opens the row, but for its "…". */
function Card({
  row,
  facts,
  bars,
  colour,
  properties,
  by,
  moves,
}: Pick<BoardProps, "properties" | "by" | "moves"> & {
  row: Page;
  facts: string[];
  /** Under them, its numbers that have a bar. */
  bars: ReactNode;
  colour: RowColour | null;
}) {
  return (
    <li
      {...rowMark(row.id)}
      {...moves.source(row.id)}
      onKeyDown={moves.onKeyDown(row.id)}
      className={cn(
        "relative py-1",
        colour && colouredCard[colour],
        moves.isDragged(row.id) && "opacity-50",
      )}
    >
      {/* In the middle between two cards. */}
      <DropLine edge={moves.lineAt(row.id)} />
      <div className="group/row relative flex flex-wrap items-start gap-1 rounded-lg bg-popover py-1.5 pr-1.5 pl-3 shadow-card">
        <RowLink
          row={row}
          as="card"
          className="flex min-w-0 flex-1 flex-col gap-0.5 py-1 outline-none after:absolute after:inset-0 after:rounded-lg hover:after:bg-accent focus-visible:after:ring-2 focus-visible:after:ring-ring"
        >
          <span className="flex items-baseline gap-2 font-medium wrap-anywhere text-strong">
            {row.icon && <RowIcon icon={row.icon} />}
            {pageTitle(row)}
          </span>
          {facts.length > 0 && (
            <span className="line-clamp-3 text-xs wrap-anywhere text-muted-foreground">
              {facts.join(", ")}
            </span>
          )}
          {bars}
        </RowLink>
        {/* Over the way to its page, which fills the card. */}
        <span className="relative z-10">
          <RowMenu row={row} order={moves} into={moves.into(row.id)} />
        </span>
        <RowButtons
          row={row}
          properties={properties}
          onPressed={goesBy(row, { by, moves })}
          className="basis-full pb-1"
        />
      </div>
    </li>
  );
}
