// A View as a table. The rows' titles stay in sight at its left, "+" and each row's
// "…" at its right, and the columns' names at the top of the page.
//
// The names are a head of their own over the table: what scrolls sideways can't also
// hold them at the top of the page, which scrolls down. The table's own head says
// them to a screen reader and takes no room; the one that shows is as wide, column
// by column, and goes along with the table sideways (`names-over-table.ts`). So does the
// line of totals, which stays at the bottom of the page.

import { pageTitle, titleColumn, type Page, type Property } from "@loom/contract";
import { askedTitle, shownType, titleNameOf, wrappedIn, type GivenValues } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Gliding } from "@loom/ui/components/gliding";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { use, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { notText } from "../find/drawn-text.ts";
import { RowIcon } from "../pages/page-icon.tsx";
import { useBroken } from "./broken-formula.tsx";
import { ColumnName, columnMark, TitleName, widthStyle, type Resize } from "./column-name.tsx";
import type { OpenDatabase } from "./database-query.ts";
import { dueDateItems } from "./due-date.ts";
import { canStartIn, GroupName, NewInGroup, type GroupActs } from "./group-head.tsx";
import { useNamesOverTable } from "./names-over-table.ts";
import { AddRows, FirstValue, isNewIn, NewRowTitle, withNew, type Naming } from "./new-row.tsx";
import { useSetupStays } from "./only-to-read.ts";
import { usePropertyPanel } from "./property-panel.tsx";
import { RowTitleField, useIsRenamed } from "./rename-row.tsx";
import { colouredRow } from "./row-colours.ts";
import { besideMark, BesideRows, besideScope } from "./row-handle.tsx";
import { OpenRow, RowLink } from "./row-link.tsx";
import { RowMenu } from "./row-menu.tsx";
import { RowsPicked, TickForAll, TickInRow } from "./selected-rows.tsx";
import { ShowMoreRows } from "./show-more-rows.tsx";
import { OnPaper, useShownRows } from "./shown-rows.ts";
import { AtItsPlace, FoldedAway, NewAtItsPlace, startOf } from "./sub-item-parts.tsx";
import { TableCell } from "./table-cell.tsx";
import { TotalCell, TotalWords } from "./table-totals.tsx";
import { cardsOf } from "./use-board-columns.ts";
import { useCells } from "./use-cells.tsx";
import { useDragOrder, useFocusAfter, type DragOrder, type Edge } from "./use-drag-order.tsx";
import { upToPanel, RoomContext, useViewWidths } from "./use-room.ts";
import { groupRowsAtOnce, type RowGroup } from "./use-row-groups.ts";
import { rowMark } from "./use-staying-row.ts";
import { RowValue } from "./values/row-value.tsx";
import type { SubItems } from "./use-sub-items.ts";
import { wrapping } from "./values/wrapping.ts";
import type { ViewHandle } from "./view-changes.ts";
import type { ShownTotal } from "./use-totals.ts";
import type { ShownRows } from "./layout.ts";
import type { InGroups } from "./view-list.tsx";

/** What stays at the left. A line sets it off once the table goes on under it. */
const atLeft =
  "sticky left-0 z-10 bg-background after:absolute after:inset-y-0 after:right-0 after:w-px after:bg-border after:opacity-0 group-data-aside/table:after:opacity-100";
/** What stays at the right, with the same line while the table goes on under it. */
const atRight =
  "sticky right-0 z-10 bg-background before:absolute before:inset-y-0 before:left-0 before:w-px before:bg-border before:opacity-0 group-data-more/table:before:opacity-100";
/**
 * The browser paints each row by itself. Without it, a cell that changes under the pointer,
 * as each one does while the table scrolls sideways, has every cell of the table painted
 * again, also those out of sight.
 */
const rowByItself = "isolate";
/** What is brought into sight isn't left under them, */
const clearOfBoth = "scroll-pr-12 scroll-pl-56";
/** nor under the line of totals. */
const clearOfTotals = "[&_:is(a,button,input)]:scroll-mb-12";

export function ViewTable({
  label,
  rows,
  properties,
  valuesOf,
  colourOf,
  today,
  naming,
  order,
  databaseId,
  database,
  view,
  change,
  groups,
  moves,
  startIn,
  addRows,
  totals,
  sub,
  subItemsOf,
  goesOn,
  newRow,
  hidesControls,
}: ShownRows &
  InGroups & {
    databaseId: string;
    database: OpenDatabase;
    /** Those that "Show more" would show under the rows that stand in no groups. */
    goesOn: readonly string[];
    /** What a row holds that is made for what is pasted under the last one; null where none is made. */
    newRow: (() => GivenValues) | null;
    /** Whether "+" after the last column is hidden, with the line over the rows. */
    hidesControls: boolean;
  }) {
  const queryClient = useQueryClient();
  const stays = useSetupStays();
  const onPaper = use(OnPaper);
  const pickedRows = use(RowsPicked);
  const { cut, tell } = use(RoomContext);
  const names = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  useViewWidths(frame);
  const panels = usePropertyPanel({
    databaseId,
    database,
    view,
    change,
    side: "right",
    row: rows[0]?.id,
  });
  const broken = useBroken(databaseId, database);
  const titleName = titleNameOf(database.setup);
  /** One that is broken says why as its sign does. */
  const failureOf = (rowId: string, propertyId: string) => {
    const failure = database.failureOf(rowId, propertyId);
    return failure && { ...failure, why: broken.get(propertyId)?.why ?? failure.why };
  };
  const ids = properties.map(({ id }) => id);
  const hasFoot = totals.all.length > 0;
  useNamesOverTable(table, names, ids.join(" "));
  useNamesOverTable(table, foot, `${ids.join(" ")} ${hasFoot}`);
  const focusAfter = useFocusAfter(ids);
  const place = (id: string, before: string | null) => change({ column: { id, before } });
  const columns = useDragOrder({
    ids,
    across: true,
    withheld: stays,
    place,
    // With its name goes all that is under it.
    drawn: (id) => {
      const at = ids.indexOf(id) + 1;
      const lines = table.current?.querySelectorAll("tr") ?? [];
      return [
        ...[...lines].map((line) => line.cells[at]),
        foot.current?.firstElementChild?.children[at],
      ];
    },
  });

  /** The column whose edge is held: its width is on its own cell until it is let go. */
  const [resized, setResized] = useState<string | null>(null);
  const cellOf: Resize["cellOf"] = (column) =>
    table.current!.querySelector<HTMLElement>(`[data-column="${column}"]`);
  const resize: Resize = {
    cellOf,
    started: setResized,
    ended: (column, width) => {
      setResized(null);
      if (width !== null) change({ column: { id: column, width } });
      else if (view.widths[column] === undefined) {
        const { style } = cellOf(column)!;
        style.width = style.minWidth = style.maxWidth = "";
      }
    },
  };
  /** Whether a column is as wide as it was set, whatever is in it. */
  const isSet = (column: string) => column === resized || view.widths[column] !== undefined;
  const wrapped = new Set(wrappedIn(database.setup, view).map(({ id }) => id));
  /** Marks a cell whose words go on in a next line. */
  const wraps = (column: string) => (wrapped.has(column) ? { "data-wraps": "" } : {});
  // One without a width takes the room that is left. If every column has one, the last does.
  const allSet = [titleColumn, ...ids].every(isSet);

  const unfolded = groups?.all.filter(({ isFolded }) => !isFolded);
  const drawnRows = unfolded?.flatMap(({ shown }) => shown) ?? rows;
  const drawnIds = drawnRows.map(({ id }) => id);
  const cells = useCells({
    viewId: view.id,
    databaseId,
    table,
    rowIds: drawnIds,
    goesOn: groups ? [] : goesOn,
    columns: [askedTitle(database.setup), ...properties],
    valuesOf,
    today,
    newRow: groups ? null : newRow,
  });

  const { aside, scrolled } = useShownRows.getState();
  useLayoutEffect(() => {
    table.current!.scrollLeft = aside[view.id] ?? 0;
    // Only as it appears.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [view.id]);

  const totalOf = (column: string) => totals.all.find((total) => total.column === column);
  /** A row, with what moves it: by itself, or in and out of a group. */
  const drawn = (row: Page, { line, depth, isDragged, menu, grab, ...moving }: Moving) => {
    const { "data-place": itsPlace, ...ofTitle } = grab;
    const values = valuesOf(row.id);
    const colour = colourOf(row.id);
    return (
      <tr
        key={row.id}
        {...rowMark(row.id)}
        {...moving}
        {...(itsPlace && { "data-place": itsPlace })}
        data-line={line ?? undefined}
        style={besideMark(row.id)}
        className={cn(
          rowByItself,
          "group/row",
          colour && colouredRow[colour],
          pickedRows?.has(row.id) && "picked-row",
          isDragged && "opacity-50",
        )}
      >
        <TableCell
          as="th"
          scope="row"
          viewId={view.id}
          row={row.id}
          column={titleColumn}
          {...wraps(titleColumn)}
          {...ofTitle}
          className={cn(sub ? plainCell : cell, atLeft, "max-w-0")}
        >
          {sub && line && (
            <span
              aria-hidden
              data-slot="landing"
              style={{ left: `${startOf(depth)}rem` }}
              className={cn(
                "pointer-events-none absolute right-0 h-0.75 bg-landing",
                line === "start" ? "top-0" : "bottom-0",
              )}
            />
          )}
          <span className="flex min-w-0 items-center in-data-wraps:items-start">
            <TickInRow row={row} />
            <AtItsPlace row={row} sub={sub}>
              <RowTitle row={row} sub={sub} />
            </AtItsPlace>
          </span>
        </TableCell>
        {properties.map((property) => (
          <TableCell
            key={property.id}
            viewId={view.id}
            row={row.id}
            column={property.id}
            data-set={isSet(property.id) || undefined}
            {...wraps(property.id)}
            className={cn(cell, "data-set:max-w-0")}
          >
            <RowValue
              row={row}
              property={property}
              value={values[property.id]}
              failure={failureOf(row.id, property.id)}
              today={today}
              setUp={(at) => panels.open(property, at, { row: row.id })}
            />
          </TableCell>
        ))}
        {!onPaper && <td className={cn(cell, atRight)}>{menu}</td>}
      </tr>
    );
  };

  const drawnNew = (each: Naming) => <NewRow naming={each} properties={properties} sub={sub} />;

  return (
    <>
      <div
        ref={frame}
        style={besideScope}
        className={cn("group/table", cut ? upToPanel : "relative")}
      >
        <BesideRows frame={frame} rows={drawnRows} source={groups ? moves.source : order.source} />
        <div data-on-screen="" className="group/names sticky top-0 z-20">
          {/* The ticks of the rows go by under it, as the rows do under the names. */}
          <TickForAll className="absolute inset-y-0 right-full bg-background touch:hidden" />
          <div
            ref={names}
            data-names=""
            role="group"
            aria-label={t("things.properties")}
            className="overflow-clip border-b bg-background"
          >
            <div className="grid">
              <div className={cn(atLeft, "relative")}>
                <TitleName
                  view={view}
                  change={change}
                  title={askedTitle(database.setup)}
                  isEdited={panels.isTitleOpen}
                  edit={panels.openTitle}
                  resize={resize}
                />
              </div>
              {properties.map((property) => (
                <ColumnName
                  key={property.id}
                  databaseId={databaseId}
                  view={view}
                  change={change}
                  property={property}
                  ids={ids}
                  order={columns}
                  place={place}
                  broken={broken.get(property.id)}
                  isEdited={panels.isOpen(property)}
                  edit={(at, asks) => panels.open(property, at, { asks })}
                  focusAfter={focusAfter}
                  resize={resize}
                  due={dueDateItems(queryClient, { databaseId, setup: database.setup }, property)}
                />
              ))}
              <div className={cn(atRight, "relative flex items-center justify-end py-1")}>
                {!stays && !hidesControls && (
                  <Button
                    variant="ghost"
                    size={properties.length === 0 ? "sm" : "icon-sm"}
                    aria-label={t("databases.setup.add")}
                    title={t("databases.setup.add")}
                    data-add-property=""
                    aria-expanded={panels.isOpen(null)}
                    className={cn(properties.length === 0 && "mr-auto")}
                    onClick={(event) => panels.open(null, event.currentTarget)}
                  >
                    <Plus />
                    {properties.length === 0 && t("databases.setup.add")}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
        <div
          ref={table}
          role="region"
          aria-label={label}
          {...cells.inTable}
          // It scrolls by itself, so the keyboard has to reach it.
          tabIndex={0}
          onScroll={(event) => {
            scrolled(view.id, event.currentTarget.scrollLeft);
          }}
          className={cn(
            "overflow-x-auto overscroll-x-contain outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            clearOfBoth,
            hasFoot && clearOfTotals,
          )}
        >
          <Gliding
            when={(groups?.all ?? [{ id: "", isFolded: false, shown: rows }]).flatMap(
              ({ id, isFolded, shown }) => [id, ...(isFolded ? [] : shown.map((row) => row.id))],
            )}
            of={() => table.current?.querySelectorAll<HTMLElement>("tbody > tr")}
            room={() => table.current}
          >
            {/* Without rows it would have no height, and what has none can't be scrolled sideways. */}
            <table
              ref={tell}
              // What needs one line stands beside the first one of what needs several.
              data-tops={wrapped.size > 0 || undefined}
              data-rows=""
              className="group/lines h-px w-full min-w-(--view-whole) border-separate border-spacing-0 text-left text-row"
            >
              <thead>
                <tr>
                  <ColumnHead
                    {...columnMark(titleColumn)}
                    style={widthStyle(view.widths[titleColumn])}
                    className={cn(
                      !isSet(titleColumn) && "w-[45%] min-w-56 paper:w-[30%] paper:min-w-32",
                    )}
                  >
                    {titleName}
                  </ColumnHead>
                  {properties.map(({ id, name, ...property }) => (
                    <ColumnHead
                      key={id}
                      className={cn(shownType(property) === "number" && "paper:text-right")}
                      {...columnMark(id)}
                      style={widthStyle(view.widths[id])}
                      total={totalOf(id)}
                    >
                      {name}
                      {broken.has(id) && <span className="inline-block w-5" />}
                    </ColumnHead>
                  ))}
                  {!onPaper && (
                    <td className={cn("p-0", !allSet && "w-10")}>
                      {/* Held open for "+": without rows nothing else in this column is as wide. */}
                      <span className="block w-10" />
                    </td>
                  )}
                </tr>
              </thead>
              {groups ? (
                groups.all.map((group) => {
                  const newHere = isNewIn(naming, group);
                  return (
                    <tbody key={group.id} {...moves.target(group)}>
                      <GroupRow
                        group={group}
                        properties={properties}
                        totals={totals.of(group.fitting)}
                        isOver={moves.isOver(group.id)}
                        startIn={startIn && canStartIn(groups, group) ? startIn : null}
                        view={view}
                        change={change}
                      />
                      {!group.isFolded && (
                        <>
                          {withNew(
                            group.shown,
                            newHere,
                            (row) =>
                              drawn(row, {
                                grab: moves.source(row.id),
                                onKeyDown: moves.onKeyDown(row.id),
                                line: moves.lineAt(row.id),
                                depth: moves.depthAt(row.id),
                                isDragged: moves.isDragged(row.id),
                                menu: (
                                  <RowMenu
                                    row={row}
                                    order={moves}
                                    into={moves.into(row.id)}
                                    sub={subItemsOf(row, group)}
                                  />
                                ),
                              }),
                            drawnNew,
                          )}
                          {addRows && canStartIn(groups, group) && (
                            <LineOfAddRows
                              columns={properties.length}
                              group={group.name}
                              start={(at) => addRows(at, group)}
                            />
                          )}
                          {group.hidden.length > 0 && (
                            <tr>
                              <td className={cn("h-list-row", atLeft)}>
                                <ShowMoreRows
                                  of={cardsOf(view.id, group.id)}
                                  hidden={group.hidden}
                                  atOnce={groupRowsAtOnce}
                                  label={t("databases.view.in", { group: group.name })}
                                />
                              </td>
                              <td colSpan={properties.length + 1} />
                            </tr>
                          )}
                        </>
                      )}
                    </tbody>
                  );
                })
              ) : (
                <tbody>
                  {withNew(
                    rows,
                    naming,
                    (row) =>
                      drawn(row, {
                        grab: order.source(row.id),
                        ...order.target(row.id),
                        onKeyDown: order.onKeyDown(row.id),
                        line: order.lineAt(row.id),
                        depth: order.depthAt(row.id),
                        isDragged: order.isDragged(row.id),
                        menu: <RowMenu row={row} order={order} sub={subItemsOf(row)} />,
                      }),
                    drawnNew,
                  )}
                  {addRows && <LineOfAddRows columns={properties.length} start={addRows} />}
                </tbody>
              )}
              {/* Where nothing stays in sight, the totals are the table's own last line. */}
              {onPaper && hasFoot && (
                <tfoot>
                  <tr>
                    {[titleColumn, ...ids].map((column) => (
                      <td key={column} className="px-0.5 py-1">
                        <TotalCell
                          total={totalOf(column)}
                          property={properties.find(({ id }) => id === column)}
                          name=""
                          view={view}
                          change={change}
                        />
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </Gliding>
        </div>
        {hasFoot && (
          <div
            ref={foot}
            role="group"
            aria-label={t("databases.lines.totals")}
            data-on-screen=""
            // Its line lies on that of the last row.
            className="sticky bottom-0 z-20 -mt-px overflow-clip border-t bg-background"
          >
            <div className="grid">
              <div className={cn(atLeft, "relative px-0.5 py-1")}>
                <TotalCell
                  total={totalOf(titleColumn)}
                  name={titleName}
                  view={view}
                  change={change}
                />
              </div>
              {properties.map((property) => (
                <div key={property.id} className="min-w-0 px-0.5 py-1">
                  <TotalCell
                    total={totalOf(property.id)}
                    property={property}
                    name={property.name}
                    view={view}
                    change={change}
                  />
                </div>
              ))}
              <div className={cn(atRight, "relative")} />
            </div>
          </div>
        )}
        {panels.panel}
      </div>
      {cells.bar}
    </>
  );
}

const plainCell =
  "h-list-row border-b px-0.5 py-0 font-normal group-data-tops/lines:pt-1 group-data-tops/lines:leading-5 group-data-tops/lines:pb-0.75 group-data-tops/lines:align-top";
/** A line at its upper or lower edge says where a dragged row goes. */
const cell = cn(
  plainCell,
  "group-data-[line=end]/row:shadow-landing-below group-data-[line=start]/row:shadow-landing-above",
);

/** What has a row move, and its "…". */
type Moving = Pick<ComponentProps<"tr">, "onKeyDown"> &
  Partial<ReturnType<DragOrder["target"]>> & {
    /** For its title: in the other cells the mouse picks them. */
    grab: ReturnType<DragOrder["source"]> & { "data-place"?: string };
    line: Edge | null;
    /** How deep it would stand there: the line starts as far in. */
    depth: number;
    isDragged: boolean;
    menu: ReactNode;
  };

/** A row's title, which a press types, and under the pointer what opens the row. */
function RowTitle({ row, sub }: { row: Page; sub: SubItems | null }) {
  if (useIsRenamed(row.id)) return <RowTitleField row={row} />;
  return (
    // One of the two is lit, the one that a press would be on.
    <span className="flex min-w-0 flex-1 items-center rounded-md not-has-[[data-open-row]:hover]:hover:bg-accent">
      <RowLink
        row={row}
        as="line"
        isTyped
        title={pageTitle(row)}
        className="flex min-h-7.5 min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 font-medium text-strong outline-none focus-visible:ring-2 focus-visible:ring-ring in-data-wraps:items-start in-data-wraps:py-1.25 touch:min-h-11"
      >
        {row.icon && <RowIcon icon={row.icon} />}
        <span className={cn("truncate", wrapping)}>{pageTitle(row)}</span>
        <FoldedAway row={row} sub={sub} />
      </RowLink>
      <OpenRow row={row} />
    </span>
  );
}

/** The new row, while it gets its title. */
const NewRow = ({
  naming,
  properties,
  sub,
}: {
  naming: Naming;
  properties: readonly Property[];
  sub: SubItems | null;
}) => (
  <tr>
    <th scope="row" className={cn(cell, atLeft)}>
      <NewAtItsPlace parent={naming.parent} sub={sub}>
        <NewRowTitle naming={naming} />
      </NewAtItsPlace>
    </th>
    {properties.map((property, index) => (
      <td key={property.id} className={cell}>
        {index === 0 && naming.onWith && <FirstValue property={property} onWith={naming.onWith} />}
      </td>
    ))}
    <td className={cn(cell, atRight)} />
  </tr>
);

/** After the rows of the table, or of a group. */
const LineOfAddRows = ({
  columns,
  ...props
}: ComponentProps<typeof AddRows> & { columns: number }) => (
  <tr>
    <td className={cn("h-list-row", atLeft)}>
      {/* Its sign starts where the titles do. */}
      <AddRows {...props} className="-ml-0.5 touch:-ml-1.5" />
    </td>
    <td colSpan={columns + 1} />
  </tr>
);

/** The line over a group, with its totals under the names of their columns. */
function GroupRow({
  group,
  properties,
  totals,
  isOver,
  startIn,
  view,
  change,
}: ViewHandle &
  GroupActs & {
    group: RowGroup;
    properties: readonly Property[];
    totals: readonly ShownTotal[];
    isOver: boolean;
  }) {
  const onPaper = use(OnPaper);
  const inGroup = "h-12 border-b px-0.5 pt-3 pb-0.5 align-bottom font-normal";
  return (
    <tr className={cn(rowByItself, "group/head")}>
      <th scope="rowgroup" className={cn(inGroup, atLeft, "max-w-0")}>
        <GroupName group={group} isOver={isOver} view={view} change={change} />
      </th>
      {properties.map((property) => {
        const total = totals.find(({ column }) => column === property.id);
        return (
          <td key={property.id} className={inGroup}>
            {total?.words && (
              <span
                title={total.why}
                className={cn(
                  // What only a screen reader hears stands in it, not in the page's corner.
                  "relative flex min-h-8 items-center px-2 touch:min-h-11",
                  shownType(property) === "number" && "justify-end",
                )}
              >
                <span className="sr-only">{total.caption} </span>
                <TotalWords total={total} />
              </span>
            )}
          </td>
        );
      })}
      {!onPaper && (
        <td className={cn(inGroup, atRight)}>
          {startIn && <NewInGroup group={group} startIn={startIn} />}
        </td>
      )}
    </tr>
  );
}

/** Takes the room its name needs in the head that shows, and none of its own height. */
function ColumnHead({
  className,
  total,
  children,
  ...props
}: ComponentProps<"th"> & {
  /** What stands at the column's other end needs room as well. */
  total?: ShownTotal | undefined;
}) {
  return (
    <th scope="col" {...props} className={cn("p-0", className)}>
      <span
        {...notText}
        className="block h-0 max-w-56 overflow-hidden pr-2.5 pl-7.5 text-xs whitespace-nowrap"
      >
        {children}
      </span>
      {total && (
        <span
          {...notText}
          aria-hidden
          className="flex h-0 max-w-56 gap-1.5 overflow-hidden px-2.5 text-row font-medium whitespace-nowrap tabular-nums"
        >
          <span className="text-xs">{total.caption}</span>
          {total.words}
        </span>
      )}
    </th>
  );
}
