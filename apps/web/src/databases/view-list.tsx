// A View as a list: each row a line with its title and, at the end of it, as many of its
// values as have room. Where a table has no room it is a list too, and there each row has up
// to three of them under its title. All of it opens the row, where the values are changed,
// but for its "…".

import { pageTitle, type Page, type RowColour } from "@loom/contract";
import { t } from "@loom/language";
import { Fold } from "@loom/ui/components/fold";
import { GlidingItems } from "@loom/ui/components/gliding";
import { cn } from "@loom/ui/lib/class-names";
import type { ComponentProps, ReactNode } from "react";
import { RowIcon } from "../pages/page-icon.tsx";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { canStartIn, GroupName, NewInGroup, type GroupActs } from "./group-head.tsx";
import { AddRows, isNewIn, NewRowTitle, withNew, type Naming } from "./new-row.tsx";
import { RowTitleField, useIsRenamed } from "./rename-row.tsx";
import { RowBars } from "./row-bars.tsx";
import { RowButtons } from "./row-buttons.tsx";
import { colouredListRow } from "./row-colours.ts";
import { useFactsAndBars, useRowFacts } from "./row-facts.ts";
import { RowHandle } from "./row-handle.tsx";
import { RowLink } from "./row-link.tsx";
import { RowMenu } from "./row-menu.tsx";
import { ListTick, useIsPicked } from "./selected-rows.tsx";
import { ShowMoreRows } from "./show-more-rows.tsx";
import { AtItsPlace, FoldedAway, NewAtItsPlace, startOf } from "./sub-item-parts.tsx";
import { cardsOf } from "./use-board-columns.ts";
import type { CardMoves } from "./use-card-moves.ts";
import { DropLine, type Edge } from "./use-drag-order.tsx";
import { groupRowsAtOnce, type RowGroup, type RowGroups } from "./use-row-groups.ts";
import { rowMark } from "./use-staying-row.ts";
import type { Totals } from "./use-totals.ts";
import type { SubItems } from "./use-sub-items.ts";
import type { ViewHandle } from "./view-changes.ts";
import type { ShownRows } from "./layout.ts";

const factsShown = 3;

/** What a View with groups or totals has besides its rows. */
export interface InGroups {
  view: ViewHandle["view"];
  change: ViewHandle["change"];
  /** Null where the rows stand in no groups. */
  groups: RowGroups | null;
  moves: CardMoves;
  /** Opens a new row in this group; null where the Database takes none, or there is no telling what puts it there. */
  startIn: GroupActs["startIn"];
  /** Has new ones typed after the rows, or those of a group; null where that can't be. */
  addRows: ((from: HTMLElement, group?: RowGroup) => void) | null;
  /** The new row that gets its title. */
  naming: Naming | null;
  totals: Totals;
  /** Null where the View shows no sub-items. */
  sub: SubItems | null;
  /** For a row's "…": a new one under it, and the ways under another row and out again. */
  subItemsOf: (row: Page, group?: RowGroup) => TreeMenuItem[];
}

export function ViewList({
  label,
  rows,
  properties,
  valuesOf,
  waits,
  colourOf,
  today,
  naming,
  order,
  view,
  change,
  groups,
  moves,
  startIn,
  addRows,
  totals,
  sub,
  subItemsOf,
  narrow,
}: ShownRows & InGroups & { narrow: boolean }) {
  const about = { properties, valuesOf, waits, today };
  const factsOf = useRowFacts(about);
  const saysOf = useFactsAndBars(about, factsShown);
  const says = (rowId: string) => {
    // A bar says something beside others under it, and at the end of a line it isn't.
    if (!narrow) return { facts: factsOf(rowId), isOneLine: true };
    const { facts, bars } = saysOf(rowId);
    return {
      facts,
      bars: <RowBars properties={bars} values={valuesOf(rowId)} today={today} />,
    };
  };
  const drawnNew = (each: Naming) => <NewListRow naming={each} sub={sub} />;
  if (groups) {
    return (
      <div role="group" aria-label={label} className="flex flex-col gap-2">
        {groups.all.map((group) => {
          const newRow = isNewIn(naming, group);
          const adds = totals.of(group.fitting).filter(({ property, words }) => property && words);
          return (
            <section
              key={group.id}
              aria-label={group.name}
              {...moves.target(group)}
              className={cn(group.isFolded && "border-b")}
            >
              <div className="group/head flex items-center gap-1">
                <span className="-ml-1 flex min-w-0 flex-1">
                  <GroupName
                    group={group}
                    isOver={moves.isOver(group.id)}
                    view={view}
                    change={change}
                  />
                </span>
                {startIn && canStartIn(groups, group) && (
                  <NewInGroup group={group} startIn={startIn} />
                )}
              </div>
              {adds.length > 0 && (
                <p className="pb-1.5 text-xs wrap-anywhere text-muted-foreground">
                  {adds.map(({ name, words }) => `${name}\u00a0${words}`).join(", ")}
                </p>
              )}
              {/* Why one can't be worked out: there is no pointer to rest on it. */}
              {adds.map(
                ({ column, why }) =>
                  why && (
                    <p key={column} className="pb-1.5 text-xs text-muted-foreground">
                      {why}
                    </p>
                  ),
              )}
              <Fold open={!group.isFolded}>
                <ul aria-label={group.name} data-rows="" className="flex flex-col border-t">
                  {withNew(
                    group.shown,
                    newRow,
                    (row) => (
                      <ListRow
                        key={row.id}
                        row={row}
                        sub={sub}
                        {...says(row.id)}
                        colour={colourOf(row.id)}
                        isDragged={moves.isDragged(row.id)}
                        line={moves.lineAt(row.id)}
                        depth={moves.depthAt(row.id)}
                        {...moves.source(row.id)}
                        onKeyDown={moves.onKeyDown(row.id)}
                      >
                        <RowButtons
                          row={row}
                          properties={properties}
                          className="max-w-1/2 justify-end"
                        />
                        <RowMenu
                          row={row}
                          order={moves}
                          into={moves.into(row.id)}
                          sub={subItemsOf(row, group)}
                        />
                      </ListRow>
                    ),
                    drawnNew,
                  )}
                </ul>
                {addRows && canStartIn(groups, group) && (
                  <AddRows
                    group={group.name}
                    start={(at) => addRows(at, group)}
                    className="mt-1.5 -ml-2.5 touch:-ml-3.5"
                  />
                )}
                <ShowMoreRows
                  of={cardsOf(view.id, group.id)}
                  hidden={group.hidden}
                  atOnce={groupRowsAtOnce}
                  label={t("databases.view.in", { group: group.name })}
                  inLine
                />
              </Fold>
            </section>
          );
        })}
      </div>
    );
  }
  return (
    <>
      {(rows.length > 0 || naming) && (
        <GlidingItems>
          <ul aria-label={label} data-rows="" className="flex flex-col border-t">
            {withNew(
              rows,
              naming,
              (row) => (
                <ListRow
                  key={row.id}
                  row={row}
                  sub={sub}
                  {...says(row.id)}
                  colour={colourOf(row.id)}
                  isDragged={order.isDragged(row.id)}
                  line={order.lineAt(row.id)}
                  depth={order.depthAt(row.id)}
                  {...order.source(row.id)}
                  {...order.target(row.id)}
                  onKeyDown={order.onKeyDown(row.id)}
                >
                  <RowButtons row={row} properties={properties} className="max-w-1/2 justify-end" />
                  <RowMenu row={row} order={order} sub={subItemsOf(row)} />
                </ListRow>
              ),
              drawnNew,
            )}
          </ul>
        </GlidingItems>
      )}
      {addRows && <AddRows start={addRows} className="mt-1.5 -ml-2.5 self-start touch:-ml-3.5" />}
    </>
  );
}

/** Its new row, while it gets its title. */
const NewListRow = ({ naming, sub = null }: { naming: Naming; sub?: SubItems | null }) => (
  <li className="flex min-h-13 items-center border-b">
    {/* Its words start where the titles under it do. */}
    <div className="-mx-2 flex min-w-0 flex-1">
      <NewAtItsPlace parent={naming.parent} sub={sub}>
        <NewRowTitle naming={naming} />
      </NewAtItsPlace>
    </div>
  </li>
);

/** One row, with what stands at its end. */
export function ListRow({
  row,
  facts,
  bars,
  isOneLine = false,
  colour,
  isDragged,
  line,
  depth = 0,
  sub = null,
  children,
  ...props
}: Omit<ComponentProps<"li">, "className"> & {
  row: Page;
  facts: readonly string[];
  /** Under them, its numbers that have a bar. */
  bars?: ReactNode;
  /** They stand at the end of its title's line, not under it. */
  isOneLine?: boolean;
  colour: RowColour | null;
  isDragged: boolean;
  /** Where a dragged one would go. */
  line: Edge | null;
  /** How deep it would stand there. */
  depth?: number;
  sub?: SubItems | null;
}) {
  const isRenamed = useIsRenamed(row.id);
  const isPicked = useIsPicked(row.id);
  return (
    <li
      {...rowMark(row.id)}
      {...props}
      data-filled={isPicked || (colour && colour !== "faint") || undefined}
      className={cn(
        "group/row relative flex items-center gap-1 border-b",
        colour && colouredListRow[colour],
        // Its fill goes past its words, as a colour does.
        isPicked && "-mx-2 px-2 picked-row",
        isDragged && "opacity-50",
      )}
    >
      <DropLine edge={line} start={startOf(depth)} />
      {"data-drag-source" in props && <RowHandle />}
      <ListTick row={row} />
      <AtItsPlace row={row} sub={sub}>
        {isRenamed ? (
          <div
            className={cn(
              "-ml-2 flex min-w-0 flex-1 items-center",
              isOneLine ? "min-h-list-row" : "min-h-13",
            )}
          >
            <RowTitleField row={row} />
          </div>
        ) : (
          <RowLink
            row={row}
            as="line"
            className={cn(
              "-ml-2 flex min-w-0 flex-1 rounded-lg px-2 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
              isOneLine
                ? "min-h-list-row items-center gap-6"
                : "min-h-13 flex-col justify-center py-1.5",
            )}
          >
            <span
              title={isOneLine ? pageTitle(row) : undefined}
              className={cn(
                "flex items-baseline gap-2 font-medium text-strong",
                isOneLine ? "min-w-2/5 flex-1" : "wrap-anywhere",
              )}
            >
              {row.icon && <RowIcon icon={row.icon} />}
              {isOneLine ? (
                <>
                  <span className="truncate">{pageTitle(row)}</span>
                  <FoldedAway row={row} sub={sub} />
                </>
              ) : (
                // The number goes with the title's last word.
                <span className="min-w-0">
                  {pageTitle(row)}
                  <FoldedAway row={row} sub={sub} inline />
                </span>
              )}
            </span>
            {facts.length > 0 &&
              (isOneLine ? (
                // Those without room go on to a second line, which isn't seen.
                <span className="flex h-lh flex-wrap justify-end gap-x-5 overflow-hidden text-xs text-muted-foreground">
                  {facts.map((fact, index) => (
                    <span key={index} className="max-w-56 truncate">
                      {fact}
                      {index < facts.length - 1 && <span className="sr-only">, </span>}
                    </span>
                  ))}
                </span>
              ) : (
                <span className="line-clamp-2 text-xs wrap-anywhere text-muted-foreground">
                  {facts.join(", ")}
                </span>
              ))}
            {bars}
          </RowLink>
        )}
      </AtItsPlace>
      {children}
    </li>
  );
}
