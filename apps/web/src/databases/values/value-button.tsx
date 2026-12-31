// A value as a button that fills its place: what it says, and a press to change it.

import { t } from "@loom/language";
import { cn } from "@loom/ui/lib/class-names";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { isText, notText } from "../../find/drawn-text.ts";
import { Bar } from "../row-bars.tsx";
import { wideAsOneLine, wrapping } from "./wrapping.ts";

export function ValueButton({
  label,
  words,
  spot,
  empty,
  atEnd = false,
  bar = null,
  mark,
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
  /** How full the bar beside a number is, and the room of that number; null without one. */
  bar?: { full: number; number: CSSProperties } | null;
  /** A small sign after the words, and what it says: the bell of a Date with a reminder. */
  mark?: { sign: ReactNode; says: string } | undefined;
  /** Its signs or tags, side by side, in place of the words. */
  children?: ReactNode;
}) {
  const says = mark ? `${words}. ${mark.says}` : words;
  return (
    <button
      type="button"
      {...isText}
      data-value={spot}
      aria-label={`${label}: ${says || (empty && empty !== t("databases.cell.empty") ? empty : t("databases.cell.isEmpty"))}`}
      title={says || undefined}
      className={cn(
        "flex min-h-7.5 w-full min-w-10 items-center rounded-md px-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-accent data-over:bg-accent data-over:ring-2 data-over:ring-ring in-data-wraps:py-1.25 touch:min-h-11",
        atEnd && "in-[td]:justify-end tabular-nums",
      )}
      {...props}
    >
      {children ? (
        <span
          className={cn(
            "flex min-w-0 flex-wrap items-center gap-1.5 py-1 in-[td:not([data-set])]:max-w-56 in-[td]:flex-nowrap in-[td]:py-0 in-[td[data-wraps]]:flex-wrap",
            wideAsOneLine,
          )}
        >
          {children}
        </span>
      ) : words ? (
        <>
          {bar && <Bar full={bar.full} className="mr-2 w-20 in-[td]:grow" />}
          <span
            style={bar?.number}
            className={cn(
              "truncate in-[td:not([data-set])]:max-w-56",
              wrapping,
              wideAsOneLine,
              bar && "shrink-0 in-[td]:text-right",
            )}
          >
            {words}
          </span>
          {mark && (
            <span {...notText} className="ml-1.5 shrink-0 text-muted-foreground">
              {mark.sign}
            </span>
          )}
        </>
      ) : (
        empty && (
          <span {...notText} className="text-muted-foreground">
            {empty}
          </span>
        )
      )}
    </button>
  );
}
