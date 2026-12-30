// A View as a table. The rows' titles stay in sight at its left, "+" and each row's
// "…" at its right, and the columns' names at the top of the page.
//
// The names are a head of their own over the table: what scrolls sideways can't also
// hold them at the top of the page, which scrolls down. The table's own head says
// them to a screen reader and takes no room; the one that shows is as wide, column
// by column, and goes along with the table sideways (`names-over-table.ts`).

import { pageTitle, titleColumn } from "@loom/contract";
import { titleNameOf } from "@loom/databases";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { use, useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { notText } from "../find/drawn-text.ts";
import { Emoji } from "../pages/page-icon.tsx";
import { pageLink } from "../shell/links.ts";
import { useBroken } from "./broken-formula.tsx";
import { ColumnName, columnMark, TitleName, widthStyle, type Resize } from "./column-name.tsx";
import type { OpenDatabase } from "./database-query.ts";
import { dueDateItems } from "./due-date.ts";
import { useNamesOverTable } from "./names-over-table.ts";
import { FirstValue, NewRowTitle, titleMark } from "./new-row.tsx";
import { OnlyToRead } from "./only-to-read.ts";
import { usePropertyPanel } from "./property-panel.tsx";
import { RowMenu } from "./row-menu.tsx";
import { useShownRows } from "./shown-rows.ts";
import { useDragOrder, useFocusAfter } from "./use-drag-order.tsx";
import { rowMark } from "./use-staying-row.ts";
import { RowValue } from "./values/row-value.tsx";
import type { ViewHandle } from "./view-changes.ts";
import type { ShownRows } from "./view-frame.tsx";

/** What stays at the left. A line sets it off once the table goes on under it. */
const atLeft =
  "sticky left-0 z-10 bg-background after:absolute after:inset-y-0 after:right-0 after:w-px after:bg-border after:opacity-0 group-data-aside/table:after:opacity-100";
/** What stays at the right. The table fades out under it while it goes on there. */
const atRight =
  "sticky right-0 z-10 bg-background before:absolute before:inset-y-0 before:right-full before:w-3 before:bg-linear-to-l before:from-background before:to-transparent before:opacity-0 group-data-more/table:before:opacity-100";
/**
 * The browser paints each row by itself. Without it, a cell that changes under the pointer,
 * as each one does while the table scrolls sideways, has every cell of the table painted
 * again, also those out of sight.
 */
const rowByItself = "isolate";
/** What is brought into sight isn't left under them. */
const clearOfBoth = "scroll-pr-12 scroll-pl-56";

export function ViewTable({
  label,
  rows,
  properties,
  valuesOf,
  today,
  naming,
  order,
  databaseId,
  database,
  view,
  change,
}: ShownRows & ViewHandle & { databaseId: string; database: OpenDatabase }) {
  const queryClient = useQueryClient();
  const onlyToRead = use(OnlyToRead);
  const names = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLDivElement>(null);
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
  useNamesOverTable(table, names, ids.join(" "));
  const focusAfter = useFocusAfter(ids);
  const place = (id: string, before: string | null) => change({ column: { id, before } });
  const columns = useDragOrder({ ids, across: true, place });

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
  // One without a width takes the room that is left. If every column has one, the last does.
  const allSet = [titleColumn, ...ids].every(isSet);

  const { aside, scrolled } = useShownRows.getState();
  useLayoutEffect(() => {
    table.current!.scrollLeft = aside[view.id] ?? 0;
    // Only as it appears.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [view.id]);

  return (
    <div className="group/table">
      <div
        ref={names}
        role="group"
        aria-label="Properties"
        className="sticky top-0 z-20 overflow-clip border-b bg-background"
      >
        <div className="grid">
          <div className={cn(atLeft, "relative")}>
            <TitleName
              view={view}
              change={change}
              name={titleName}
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
            {!onlyToRead && (
              <Button
                variant="ghost"
                size={properties.length === 0 ? "sm" : "icon-sm"}
                aria-label="Add a Property"
                title="Add a Property"
                data-add-property=""
                aria-expanded={panels.isOpen(null)}
                className={cn(properties.length === 0 && "mr-auto")}
                onClick={(event) => panels.open(null, event.currentTarget)}
              >
                <Plus />
                {properties.length === 0 && "Add a Property"}
              </Button>
            )}
          </div>
        </div>
      </div>
      <div
        ref={table}
        role="region"
        aria-label={label}
        // It scrolls by itself, so the keyboard has to reach it.
        tabIndex={0}
        onScroll={(event) => {
          scrolled(view.id, event.currentTarget.scrollLeft);
        }}
        className={cn(
          "overflow-x-auto overscroll-x-contain outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          clearOfBoth,
        )}
      >
        {/* Without rows it would have no height, and what has none can't be scrolled sideways. */}
        <table className="h-px w-full border-separate border-spacing-0 text-left text-row">
          <thead>
            <tr>
              <ColumnHead
                {...columnMark(titleColumn)}
                style={widthStyle(view.widths[titleColumn])}
                className={cn(!isSet(titleColumn) && "w-[45%] min-w-56")}
              >
                {titleName}
              </ColumnHead>
              {properties.map(({ id, name }) => (
                <ColumnHead key={id} {...columnMark(id)} style={widthStyle(view.widths[id])}>
                  {name}
                  {broken.has(id) && <span className="inline-block w-5" />}
                </ColumnHead>
              ))}
              <td className={cn("p-0", !allSet && "w-10")}>
                {/* Held open for "+": without rows nothing else in this column is as wide. */}
                <span className="block w-10" />
              </td>
            </tr>
          </thead>
          <tbody>
            {naming && (
              <tr>
                <th scope="row" className={cn(cell, atLeft)}>
                  <NewRowTitle naming={naming} />
                </th>
                {properties.map((property, index) => (
                  <td key={property.id} className={cell}>
                    {index === 0 && naming.onWith && (
                      <FirstValue property={property} onWith={naming.onWith} />
                    )}
                  </td>
                ))}
                <td className={cn(cell, atRight)} />
              </tr>
            )}
            {rows.map((row) => {
              const values = valuesOf(row.id);
              return (
                <tr
                  key={row.id}
                  {...rowMark(row.id)}
                  {...order.source(row.id)}
                  {...order.target(row.id)}
                  data-line={order.lineAt(row.id) ?? undefined}
                  onKeyDown={order.onKeyDown(row.id)}
                  className={cn(rowByItself, "group/row", order.isDragged(row.id) && "opacity-50")}
                >
                  <th scope="row" className={cn(cell, atLeft, "max-w-0")}>
                    <Link
                      {...pageLink(row)}
                      {...titleMark(row.id)}
                      title={pageTitle(row)}
                      // The row is dragged, not the way to it.
                      draggable={false}
                      className="flex min-h-7.5 items-center gap-2 rounded-md px-1.5 font-medium text-strong outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11"
                    >
                      {row.icon && <Emoji>{row.icon}</Emoji>}
                      <span className="truncate">{pageTitle(row)}</span>
                    </Link>
                  </th>
                  {properties.map((property) => (
                    <td
                      key={property.id}
                      data-set={isSet(property.id) || undefined}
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
                    </td>
                  ))}
                  <td className={cn(cell, atRight)}>
                    <RowMenu row={row} order={order} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {panels.panel}
    </div>
  );
}

/** A line at its upper or lower edge says where a dragged row goes. */
const cell =
  "h-list-row border-b px-0.5 py-0 font-normal group-data-[line=end]/row:shadow-mark-below group-data-[line=start]/row:shadow-mark-above";

/** Takes the room its name needs in the head that shows, and none of its own height. */
function ColumnHead({ className, children, ...props }: ComponentProps<"th">) {
  return (
    <th scope="col" {...props} className={cn("p-0", className)}>
      <span
        {...notText}
        className="block h-0 max-w-56 overflow-hidden pr-2.5 pl-7.5 text-xs whitespace-nowrap"
      >
        {children}
      </span>
    </th>
  );
}
