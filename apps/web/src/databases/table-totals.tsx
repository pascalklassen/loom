// The totals under a table, a cell under each column, and as lines under a list. The line
// stays at the bottom of the page while the table goes on under it.

import { titleColumn, type Property } from "@loom/contract";
import { shownType } from "@loom/databases";
import { t } from "@loom/language";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { cn } from "@loom/ui/lib/class-names";
import { use, type ReactNode } from "react";
import { TreeDropdownItems } from "../shell/tree-menu.tsx";
import { OnlyToRead } from "./only-to-read.ts";
import { totalChoices, type ShownTotal } from "./use-totals.ts";
import type { ViewHandle } from "./view-changes.ts";

/** The cell of a column in that line: its total, and the menu to pick another. */
export function TotalCell({
  total,
  property,
  name,
  view,
  change,
}: ViewHandle & {
  total: ShownTotal | undefined;
  /** None for the column of the titles. */
  property?: Property;
  /** What the column is called. */
  name: string;
}) {
  const onlyToRead = use(OnlyToRead);
  const choices = totalChoices({ view, change }, property);
  if (!choices) return null;
  const atEnd = property !== undefined && shownType(property) === "number";
  const look = cn(
    "flex min-h-8 w-full min-w-0 items-baseline gap-1.5 rounded-md py-1.5 text-row",
    // It starts where the titles over it do.
    property ? "px-2" : "px-1.5",
    atEnd && "justify-end",
  );
  const says = total && <Says total={total} label={total.caption} />;
  if (onlyToRead) return <div className={look}>{says}</div>;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-total={property?.id ?? titleColumn}
          title={total?.why}
          className={cn(
            look,
            "group/total outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-expanded:bg-accent touch:min-h-11 touch:items-center",
          )}
        >
          <span className="sr-only">{t("databases.lines.totalOf", { property: name })}:</span>
          {says ?? (
            <span className="text-xs text-muted-foreground opacity-0 group-hover/total:opacity-100 group-focus-visible/total:opacity-100 group-aria-expanded/total:opacity-100 touch:opacity-100">
              {t("databases.lines.total")}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <TreeDropdownItems
        align={atEnd ? "end" : "start"}
        about={total?.why}
        items={choices.choices}
      />
    </DropdownMenu>
  );
}

const Says = ({ total, label }: { total: ShownTotal; label: string }) => (
  <>
    <span className="min-w-0 truncate text-xs text-muted-foreground">{label}</span>
    {total.words && <TotalWords total={total} />}
  </>
);

/** What came out, as a value in its column stands. */
export const TotalWords = ({ total: { words, why } }: { total: ShownTotal }) => (
  <span
    className={cn(
      "shrink-0 tabular-nums",
      why === undefined ? "font-medium text-strong" : "text-muted-foreground",
    )}
  >
    {words}
  </span>
);

/** Under a list, each on a line of its own: "Hours: 12". */
export function TotalLines({ totals }: { totals: readonly ShownTotal[] }) {
  if (totals.length === 0) return null;
  return (
    <ul aria-label={t("databases.lines.totals")} className="flex flex-col gap-0.5 py-3 text-row">
      {totals.map((total) => (
        <li key={total.column} className="wrap-anywhere">
          <Named total={total} />
          {total.why && <span className="block text-xs text-muted-foreground">{total.why}</span>}
        </li>
      ))}
    </ul>
  );
}

const Named = ({ total }: { total: ShownTotal }): ReactNode => (
  <>
    <span className="text-muted-foreground">{total.name}:</span> <TotalWords total={total} />
  </>
);
