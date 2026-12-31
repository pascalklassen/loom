// A cell of a table, which can be picked with those around it.

import { cn } from "@loom/ui/lib/class-names";
import type { ComponentProps } from "react";
import { edgesIn, useCellRange } from "./cell-range.ts";

export function TableCell({
  as: As = "td",
  viewId,
  row,
  column,
  className,
  ...props
}: Omit<ComponentProps<"td">, "ref"> & {
  /** The titles head their rows. */
  as?: "td" | "th";
  viewId: string;
  row: string;
  /** Its Property, or `titleColumn`. */
  column: string;
}) {
  const edges = useCellRange(({ range }) => edgesIn(range, viewId, { row, column }));
  return (
    <As
      {...props}
      data-cell={column}
      data-picked={edges}
      className={cn(
        "scroll-mt-12 scroll-mb-16 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        className,
        edges !== undefined && "picked-cell",
      )}
    />
  );
}
