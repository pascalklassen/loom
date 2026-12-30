// A View where there is no room for a table: each row its title and up to three of
// its Properties. All of it opens the row, where the values are changed, but for its "…".

import { pageTitle, type Page } from "@loom/contract";
import { cn } from "@loom/ui/lib/class-names";
import { Link } from "@tanstack/react-router";
import type { ComponentProps } from "react";
import { Emoji } from "../pages/page-icon.tsx";
import { pageLink } from "../shell/links.ts";
import { NewRowTitle, titleMark, type Naming } from "./new-row.tsx";
import { RowButtons } from "./row-buttons.tsx";
import { useRowFacts } from "./row-facts.ts";
import { RowMenu } from "./row-menu.tsx";
import { DropLine, type Edge } from "./use-drag-order.tsx";
import { rowMark } from "./use-staying-row.ts";
import type { ShownRows } from "./view-frame.tsx";

const factsShown = 3;

export function ViewList({
  label,
  rows,
  properties,
  valuesOf,
  waits,
  today,
  naming,
  order,
}: ShownRows) {
  const factsOf = useRowFacts({ properties, valuesOf, waits, today });
  if (rows.length === 0 && !naming) return null;
  return (
    <ul aria-label={label} className="flex flex-col border-t">
      {naming && <NewListRow naming={naming} />}
      {rows.map((row) => (
        <ListRow
          key={row.id}
          row={row}
          facts={factsOf(row.id).slice(0, factsShown)}
          isDragged={order.isDragged(row.id)}
          line={order.lineAt(row.id)}
          {...order.source(row.id)}
          {...order.target(row.id)}
          onKeyDown={order.onKeyDown(row.id)}
        >
          <RowButtons row={row} properties={properties} className="max-w-1/2 justify-end" />
          <RowMenu row={row} order={order} />
        </ListRow>
      ))}
    </ul>
  );
}

/** Its new row on top, while it gets its title. */
export const NewListRow = ({ naming }: { naming: Naming }) => (
  <li className="flex min-h-13 items-center border-b">
    {/* Its words start where the titles under it do. */}
    <div className="-mx-2 flex min-w-0 flex-1">
      <NewRowTitle naming={naming} />
    </div>
  </li>
);

/** One row, with what stands at its end. */
export function ListRow({
  row,
  facts,
  isDragged,
  line,
  children,
  ...props
}: Omit<ComponentProps<"li">, "className"> & {
  row: Page;
  facts: readonly string[];
  isDragged: boolean;
  /** Where a dragged one would go. */
  line: Edge | null;
}) {
  return (
    <li
      {...rowMark(row.id)}
      {...props}
      className={cn(
        "group/row relative flex items-center gap-1 border-b",
        isDragged && "opacity-50",
      )}
    >
      <DropLine edge={line} />
      <Link
        {...pageLink(row)}
        {...titleMark(row.id)}
        // The row is dragged, not the way to it.
        draggable={false}
        className="-ml-2 flex min-h-13 min-w-0 flex-1 flex-col justify-center rounded-lg px-2 py-1.5 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex items-baseline gap-2 font-medium wrap-anywhere text-strong">
          {row.icon && <Emoji>{row.icon}</Emoji>}
          {pageTitle(row)}
        </span>
        {facts.length > 0 && (
          <span className="line-clamp-2 text-xs wrap-anywhere text-muted-foreground">
            {facts.join(", ")}
          </span>
        )}
      </Link>
      {children}
    </li>
  );
}
