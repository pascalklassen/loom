// A value as a button that fills its place: what it says, and a press to change it.

import { cn } from "@loom/ui/lib/class-names";
import type { ComponentProps, ReactNode } from "react";
import { isText, notText } from "../../find/drawn-text.ts";

export function ValueButton({
  label,
  words,
  spot,
  empty,
  atEnd = false,
  children,
  ...props
}: Omit<ComponentProps<"button">, "className"> & {
  label: string;
  /** What the value says; "" while it is empty. */
  words: string;
  spot: string;
  empty: string | undefined;
  /** In a table a number stands at its column's end. */
  atEnd?: boolean;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      {...isText}
      data-value={spot}
      aria-label={`${label}: ${words || "empty"}`}
      title={words || undefined}
      className={cn(
        "flex min-h-7.5 w-full min-w-10 items-center rounded-md px-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-accent touch:min-h-11",
        atEnd && "in-[td]:justify-end tabular-nums",
      )}
      {...props}
    >
      {children ??
        (words ? (
          <span className="truncate in-[td]:max-w-56">{words}</span>
        ) : (
          empty && (
            <span {...notText} className="text-muted-foreground">
              {empty}
            </span>
          )
        ))}
    </button>
  );
}
