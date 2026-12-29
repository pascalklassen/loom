// A View as a table. The rows' titles stay in sight at its left, "+" and each row's
// "…" at its right, and the columns' names at the top of the page.
//
// The names are a head of their own over the table: what scrolls sideways can't also
// hold them at the top of the page, which scrolls down. The table's own head says
// them to a screen reader and takes no room; the one that shows is as wide, column
// by column, and follows the table sideways.

import { pageTitle, type Page, type View } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { Ellipsis, Plus } from "lucide-react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { notText } from "../find/drawn-text.ts";
import { askWhereTo } from "../pages/move-page-store.ts";
import { Emoji } from "../pages/page-icon.tsx";
import { pageLink } from "../shell/links.ts";
import { TreeDropdownItems } from "../shell/tree-menu.tsx";
import { deletePage } from "../trash/deleting.ts";
import type { OpenDatabase } from "./database-query.ts";
import { NewRowTitle, titleMark } from "./new-row.tsx";
import { nameOf, usePropertyPanel } from "./property-panel.tsx";
import { TypeSign } from "./property-types.tsx";
import { useShownRows } from "./shown-rows.ts";
import { RowValue } from "./values/row-value.tsx";
import type { ShownRows } from "./view-frame.tsx";

/** What stays at the left. A line sets it off once the table goes on under it. */
const atLeft =
  "sticky left-0 z-10 bg-background after:absolute after:inset-y-0 after:right-0 after:w-px after:bg-border after:opacity-0 group-data-aside/table:after:opacity-100";
/** What stays at the right. The table fades out under it while it goes on there. */
const atRight =
  "sticky right-0 z-10 bg-background before:absolute before:inset-y-0 before:right-full before:w-3 before:bg-linear-to-l before:from-background before:to-transparent before:opacity-0 group-data-more/table:before:opacity-100";
/** What is brought into sight isn't left under them. */
const clearOfBoth = "scroll-pr-12 scroll-pl-56";

export function ViewTable({
  label,
  rows,
  properties,
  valuesOf,
  today,
  naming,
  databaseId,
  database,
  view,
}: ShownRows & { databaseId: string; database: OpenDatabase; view: View }) {
  const names = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLDivElement>(null);
  const panels = usePropertyPanel({ databaseId, database, view, side: "right" });
  const columns = properties.map(({ id }) => id).join(" ");
  useSameWidths(table, names, columns);

  const { aside, scrolled } = useShownRows.getState();
  useLayoutEffect(() => {
    table.current!.scrollLeft = aside[view.id] ?? 0;
    // Only as it appears.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [view.id]);
  const follow = (from: HTMLElement, to: HTMLElement | null) => {
    if (to && to.scrollLeft !== from.scrollLeft) to.scrollLeft = from.scrollLeft;
    showWhatGoesOn(from);
    scrolled(view.id, from.scrollLeft);
  };

  return (
    <div className="group/table">
      <div
        ref={names}
        role="group"
        aria-label="Properties"
        // A name that gets the focus from the keyboard is brought into sight here.
        onScroll={(event) => follow(event.currentTarget, table.current)}
        className={cn("sticky top-0 z-20 overflow-hidden border-b bg-background", clearOfBoth)}
      >
        <div className="grid">
          <div className={cn(atLeft, "flex items-center px-2 text-xs text-muted-foreground")}>
            Title
          </div>
          {properties.map((property) => (
            <div key={property.id} className="min-w-0 px-0.5 py-1">
              <button
                type="button"
                {...nameOf(property.id)}
                aria-expanded={panels.isOpen(property)}
                onClick={(event) => panels.open(property, event.currentTarget)}
                className={cn(
                  "flex min-h-7 w-full items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-expanded:bg-accent touch:min-h-11",
                  property.type === "number" && "justify-end",
                )}
              >
                <TypeSign type={property.type} />
                <span className="truncate">{property.name}</span>
              </button>
            </div>
          ))}
          <div className={cn(atRight, "flex items-center justify-end py-1")}>
            <Button
              variant="ghost"
              size={properties.length === 0 ? "sm" : "icon-sm"}
              aria-label="Add a Property"
              title="Add a Property"
              aria-expanded={panels.isOpen(null)}
              className={cn(properties.length === 0 && "mr-auto")}
              onClick={(event) => panels.open(null, event.currentTarget)}
            >
              <Plus />
              {properties.length === 0 && "Add a Property"}
            </Button>
          </div>
        </div>
      </div>
      <div
        ref={table}
        role="region"
        aria-label={label}
        // It scrolls by itself, so the keyboard has to reach it.
        tabIndex={0}
        onScroll={(event) => follow(event.currentTarget, names.current)}
        className={cn(
          "overflow-x-auto overscroll-x-contain outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          clearOfBoth,
        )}
      >
        <table className="w-full border-separate border-spacing-0 text-left text-row">
          <thead>
            <tr>
              <ColumnName className="w-[45%] min-w-56">Title</ColumnName>
              {properties.map((property) => (
                <ColumnName key={property.id}>{property.name}</ColumnName>
              ))}
              <td className="w-10 p-0">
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
                {properties.map(({ id }) => (
                  <td key={id} className={cell} />
                ))}
                <td className={cn(cell, atRight)} />
              </tr>
            )}
            {rows.map((row) => {
              const values = valuesOf(row.id);
              return (
                <tr key={row.id} className="group/row">
                  <th scope="row" className={cn(cell, atLeft, "max-w-0")}>
                    <Link
                      {...pageLink(row)}
                      {...titleMark(row.id)}
                      title={pageTitle(row)}
                      className="flex min-h-7.5 items-center gap-2 rounded-md px-1.5 font-medium text-strong outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11"
                    >
                      {row.icon && <Emoji>{row.icon}</Emoji>}
                      <span className="truncate">{pageTitle(row)}</span>
                    </Link>
                  </th>
                  {properties.map((property) => (
                    <td key={property.id} className={cell}>
                      <RowValue
                        row={row}
                        property={property}
                        value={values[property.id]}
                        today={today}
                        setUp={(at) => panels.open(property, at)}
                      />
                    </td>
                  ))}
                  <td className={cn(cell, atRight)}>
                    <RowMenu row={row} />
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

const cell = "h-list-row border-b px-0.5 py-0 font-normal";

/** Takes the room its name needs in the head that shows, and none of its own height. */
function ColumnName({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <th scope="col" className={cn("p-0", className)}>
      <span
        {...notText}
        className="block h-0 max-w-56 overflow-hidden pr-2.5 pl-7.5 text-xs whitespace-nowrap"
      >
        {children}
      </span>
    </th>
  );
}

/** Gives the names over a table the widths of its columns, whenever those change. */
function useSameWidths(
  table: { current: HTMLElement | null },
  names: { current: HTMLElement | null },
  /** Which columns there are. */
  columns: string,
): void {
  useLayoutEffect(() => {
    const cells = [...table.current!.querySelectorAll<HTMLElement>("thead > tr > *")];
    const grid = names.current!.firstElementChild as HTMLElement;
    // Written right here, before the page is painted: both always show the same widths.
    const fit = () => {
      const widths = cells.map((each) => each.getBoundingClientRect().width);
      grid.style.gridTemplateColumns = widths.map((width) => `${width}px`).join(" ");
      grid.style.width = `${widths.reduce((sum, width) => sum + width, 0)}px`;
      names.current!.scrollLeft = table.current!.scrollLeft;
      showWhatGoesOn(table.current!);
    };
    fit();
    const observer = new ResizeObserver(fit);
    for (const each of cells) observer.observe(each);
    return () => observer.disconnect();
  }, [table, names, columns]);
}

/** Marks the table where it goes on under what stays: at its left, at its right. */
function showWhatGoesOn({ scrollLeft, scrollWidth, clientWidth, parentElement }: HTMLElement) {
  parentElement!.toggleAttribute("data-aside", scrollLeft > 0);
  parentElement!.toggleAttribute("data-more", scrollWidth - clientWidth - scrollLeft > 1);
}

function RowMenu({ row }: { row: Page }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  return (
    <DropdownMenu modal={false}>
      <span className="flex justify-end opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 has-data-[state=open]:opacity-100 touch:opacity-100">
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`More for ${pageTitle(row)}`}>
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
      </span>
      <TreeDropdownItems
        items={[
          { label: "Open", run: () => void router.navigate(pageLink(row)) },
          { label: "Move to…", run: () => askWhereTo(row.id) },
          { label: "Delete", run: () => void deletePage(queryClient, row), separated: true },
        ]}
      />
    </DropdownMenu>
  );
}
