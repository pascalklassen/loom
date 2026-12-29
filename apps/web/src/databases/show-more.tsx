// "Show 50 more" under the rows of a View, or under the cards of a board's column.

import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { useLayoutEffect, useRef } from "react";
import { titleOf } from "./new-row.tsx";
import { useShownRows } from "./shown-rows.ts";

/** How many of them show. */
export const useMost = (of: string, atOnce: number): number =>
  useShownRows((state) => state.most[of]) ?? atOnce;

export function ShowMore({
  of,
  hidden,
  atOnce,
  label = "",
  inLine = false,
}: {
  /** Whose number it is that shows (`useShownRows`). */
  of: string;
  /** The ids of those that don't show, in order. */
  hidden: readonly string[];
  /** How many show at first, and how many more each time. */
  atOnce: number;
  /** What there is more of, for a screen reader, where several stand side by side. */
  label?: string;
  /** Its words start where those of the rows do. */
  inLine?: boolean;
}) {
  const most = useMost(of, atOnce);
  // The button goes once all of them show; then the first one it showed takes the focus.
  const firstNew = useRef<string | null>(null);
  useLayoutEffect(() => {
    const id = firstNew.current;
    firstNew.current = null;
    if (id && hidden.length === 0) titleOf(id)?.focus({ preventScroll: true });
  }, [most, hidden.length]);
  if (hidden.length === 0) return null;
  return (
    <Button
      variant="ghost"
      size="sm"
      className={cn("mt-1.5 self-start", inLine && "-ml-2.5 touch:-ml-3.5")}
      onClick={() => {
        firstNew.current = hidden[0]!;
        useShownRows.getState().show(of, most + atOnce);
      }}
    >
      Show {Math.min(atOnce, hidden.length)} more
      {label && <span className="sr-only"> {label}</span>}
    </Button>
  );
}
