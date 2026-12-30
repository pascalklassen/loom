// A View as figures: its totals alone, each a large number with its name under it. A press
// leads to the rows it is made of. Without totals of its own it counts its rows.

import type { Day, Page, View } from "@loom/contract";
import { figureName, rowsBehind, totalsIn } from "@loom/databases";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { Plus } from "lucide-react";
import { use, useState } from "react";
import type { OpenDatabase } from "./database-query.ts";
import { OnlyToRead } from "./only-to-read.ts";
import { colouredFigure } from "./row-colours.ts";
import { RowsBehind, type Behind } from "./rows-behind.tsx";
import type { ShownTotal } from "./use-totals.ts";

export function ViewFigures({
  label,
  view,
  database,
  figures,
  rows,
  today,
  addTotal,
}: {
  /** What it is called, for a screen reader. */
  label: string;
  view: View;
  database: OpenDatabase;
  figures: readonly ShownTotal[];
  /** All that fit. */
  rows: readonly Page[];
  today: Day;
  /** Opens the panel in which it gets one. */
  addTotal: (at: HTMLElement) => void;
}) {
  const onlyToRead = use(OnlyToRead);
  const [behind, setBehind] = useState<Behind | null>(null);
  const { setup, valuesOf } = database;
  const isCountAlone = totalsIn(setup, view).length === 0;
  return (
    <div className="flex flex-col items-start gap-2 pb-2">
      <ul
        aria-label={label}
        className="-mx-2.5 grid w-[calc(100%+1.25rem)] grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-1"
      >
        {figures.map((figure) => (
          <Figure
            key={figure.column}
            figure={figure}
            open={(at, title) =>
              setBehind({
                at,
                title,
                property: figure.property,
                rows: figure.came ? rowsBehind(rows, figure.came, valuesOf) : [],
              })
            }
          />
        ))}
      </ul>
      {isCountAlone && !onlyToRead && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <p className="text-muted-foreground">It counts its rows until you add a total.</p>
          <Button
            variant="outline"
            size="sm"
            onClick={({ currentTarget }) => addTotal(currentTarget)}
          >
            <Plus />
            Add a total
          </Button>
        </div>
      )}
      <RowsBehind
        behind={behind}
        close={() => setBehind(null)}
        viewId={view.id}
        valuesOf={valuesOf}
        today={today}
      />
    </div>
  );
}

function Figure({
  figure,
  open,
}: {
  figure: ShownTotal;
  open: (at: HTMLElement, title: string) => void;
}) {
  const { words, why, colour, came } = figure;
  const name = figureName(figure);
  const says = words || "–";
  return (
    <li className="@container max-w-96 min-w-0">
      <button
        type="button"
        // While it waits there is nothing to show yet.
        disabled={came === undefined}
        aria-haspopup="dialog"
        title={why}
        className={cn(
          "flex w-full flex-col items-start rounded-lg px-2.5 py-1.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
          colour && colouredFigure[colour],
        )}
        onClick={({ currentTarget }) => open(currentTarget, `${name}: ${says}`)}
      >
        <span
          className={cn(
            "max-w-full truncate text-figure",
            why === undefined && words ? "text-strong" : "text-muted-foreground",
          )}
          // The names under them stand in one line, however small a number is.
          style={{ fontSize: fitting(says), lineHeight: "calc(var(--text-figure) * 1.2)" }}
        >
          {says}
        </span>
        <span className="max-w-full text-row wrap-anywhere text-muted-foreground">{name}</span>
        {why && <span className="text-xs wrap-anywhere text-muted-foreground">{why}</span>}
      </button>
    </li>
  );
}

/** The size at which it fits its place, down to that of a small heading: a digit is wider than a comma. */
const fitting = (words: string): string => {
  const ems = [...words].reduce((sum, sign) => sum + (/[.,\s'’:]/.test(sign) ? 0.32 : 0.66), 0);
  return `clamp(var(--text-workspace-title), calc((100cqi - 1.25rem) / ${ems.toFixed(2)}), var(--text-figure))`;
};
