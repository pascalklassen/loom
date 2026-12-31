// What a table and a list draw of sub-items: how far in a row stands, the arrow that folds
// those under it away, and how many that are while they are folded.

import { pageTitle, type Page } from "@loom/contract";
import { t } from "@loom/language";
import { cn } from "@loom/ui/lib/class-names";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { notText } from "../find/drawn-text.ts";
import type { SubItems } from "./use-sub-items.ts";

/** Further in there is no telling them apart by it, and less and less room for the title. */
const deepest = 8;

/** How far in a row stands there, in rem. */
export const startOf = (depth: number) => Math.min(depth, deepest) * 1.25;

const In = ({ depth }: { depth: number }) =>
  depth > 0 && <span aria-hidden className="shrink-0" style={{ width: `${startOf(depth)}rem` }} />;

/** Its arrow stands right under that of a group. */
const arrowRoom = "-ml-0.5 w-6 shrink-0 touch:w-9";

/** A row's title, where the row stands. `children` alone in a View without sub-items. */
export function AtItsPlace({
  row,
  sub,
  children,
}: {
  row: Page;
  sub: SubItems | null;
  children: ReactNode;
}) {
  const place = sub?.placeOf(row.id);
  if (!sub || !place) return children;
  const { depth, holds, isFolded, parent } = place;
  const title = pageTitle(row);
  const over = parent === null ? undefined : sub.placeOf(parent)?.row;
  return (
    // What only a screen reader hears stands in it, not in the page's corner.
    <span className="relative flex min-w-0 flex-1 items-center in-data-wraps:items-start">
      <In depth={depth} />
      {holds > 0 ? (
        <button
          type="button"
          aria-label={t(isFolded ? "shell.unfold" : "shell.fold", { title })}
          aria-expanded={!isFolded}
          onClick={() => sub.fold(row.id, !isFolded)}
          className={cn(
            "flex h-7.5 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring touch:h-11",
            arrowRoom,
          )}
        >
          <ChevronRight
            aria-hidden
            className={cn("size-4 transition-transform", !isFolded && "rotate-90")}
          />
        </button>
      ) : (
        sub.isDeep && <span aria-hidden className={arrowRoom} />
      )}
      {children}
      {over && (
        <span {...notText} className="sr-only">
          {t("databases.view.under", { title: pageTitle(over) })}
        </span>
      )}
    </span>
  );
}

/** The new row's title, where it will stand: as the first one under its row. */
export function NewAtItsPlace({
  parent,
  sub,
  children,
}: {
  parent: string | undefined;
  sub: SubItems | null;
  children: ReactNode;
}) {
  const place = parent === undefined ? undefined : sub?.placeOf(parent);
  if (!sub || (!sub.isDeep && !place)) return children;
  return (
    <span className="flex min-w-0 flex-1 items-center">
      <In depth={place ? place.depth + 1 : 0} />
      <span aria-hidden className={arrowRoom} />
      {children}
    </span>
  );
}

/** How many sub-items a folded row has, after its title. */
export function FoldedAway({
  row,
  sub,
  inline = false,
}: {
  row: Page;
  sub: SubItems | null;
  /** In the title's own text, which may take several lines. */
  inline?: boolean;
}) {
  const place = sub?.placeOf(row.id);
  if (!place?.isFolded) return null;
  return (
    <>
      {inline && "\u00a0\u00a0"}
      <span
        {...notText}
        className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums"
      >
        <span aria-hidden>{place.holds}</span>
        <span className="sr-only"> {t("databases.view.subItemsOf", { count: place.holds })}</span>
      </span>
    </>
  );
}
