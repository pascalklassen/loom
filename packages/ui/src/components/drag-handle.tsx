// The six dots that whatever can be put in another order is taken hold of by, the same
// everywhere: at the left of a block, a row or a line of a list, and on the edge of a table in
// a Page. Never under touch, where
// nothing is dragged and menus do the same.

import type * as React from "react";
import { GripVertical } from "lucide-react";
import { Button, buttonVariants } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";

const look = "cursor-grab touch-none text-muted-foreground active:cursor-grabbing touch:hidden";

/**
 * With a name it is a button, which a press can open a menu from. Without one it is for the
 * pointer alone: then the line it stands in has a menu and keys that do the same.
 */
export function DragHandle({
  className,
  "aria-label": label,
  isOnEdge = false,
  ...props
}: Omit<React.ComponentProps<"button">, "type" | "children"> & {
  /** It lies on the edge of what it drags, as narrow as the room there, and hides the edge. */
  isOnEdge?: boolean;
}) {
  const dots = <GripVertical className={cn("fill-current", isOnEdge ? "size-3" : "size-3.5")} />;
  if (label === undefined) {
    return (
      <span
        aria-hidden
        data-slot="drag-handle"
        className={cn(buttonVariants({ variant: "ghost", size: "grip" }), look, className)}
        {...(props as React.ComponentProps<"span">)}
      >
        {dots}
      </span>
    );
  }
  return (
    <Button
      variant={isOnEdge ? "table-grip" : "ghost"}
      size={isOnEdge ? "table-grip" : "grip"}
      tabIndex={-1}
      aria-label={label}
      className={cn(look, className)}
      {...props}
      data-slot="drag-handle"
    >
      {dots}
    </Button>
  );
}
