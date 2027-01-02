// A View as figures: its totals alone, each a large number with its name under it. A press
// leads to the rows it is made of. Without totals of its own it counts its rows.

import { fold, type Day, type Page } from "@loom/contract";
import { figureName, rowsBehind, totalsIn } from "@loom/databases";
import { t } from "@loom/language";
import { cn } from "@loom/ui/lib/class-names";
import { boxStyle } from "@loom/ui/lib/page-look";
import { StyleAround } from "../pages/page-look.tsx";
import { use, useState, type CSSProperties } from "react";
import type { OpenDatabase } from "./database-query.ts";
import { halvesOf, spansOf, widthsOfFigures } from "./figure-widths.ts";
import { standsByNothing, type Layout, type ToDraw } from "./layout.ts";
import { NoRows } from "./no-rows.tsx";
import { useSetupStays } from "./only-to-read.ts";
import { colouredFigure } from "./row-colours.ts";
import { RowsBehind, type Behind } from "./rows-behind.tsx";
import { withoutRows } from "./rows-in-order.ts";
import { useTotals, type ShownTotal } from "./use-totals.ts";
import type { ViewHandle } from "./view-changes.ts";
import { AddTotal } from "./view-panels.tsx";

export function ViewFigures({
  label,
  view,
  database,
  figures,
  rows,
  today,
  isTile,
  change,
}: ViewHandle & {
  /** What it is called, for a screen reader. */
  label: string;
  database: OpenDatabase;
  figures: readonly ShownTotal[];
  /** All that fit. */
  rows: readonly Page[];
  today: Day;
  /** On a dashboard, where nothing is set up. */
  isTile: boolean;
}) {
  const stays = useSetupStays();
  const [behind, setBehind] = useState<Behind | null>(null);
  const { setup, valuesOf } = database;
  const isCountAlone = totalsIn(setup, view).length === 0;
  // A tile is a card already.
  const look = isTile ? undefined : use(StyleAround)?.figures;
  const inCards = look?.cards === true;
  const widths = widthsOfFigures(
    figures.map(figureName),
    (name) => look?.widths?.find((its) => fold(its.name) === fold(name))?.width,
  );
  const [spans, halves] = [spansOf(widths ?? []), halvesOf(widths ?? [])];
  return (
    <div
      className={cn("flex flex-col items-start gap-2", !inCards && "pb-2", widths && "@container")}
    >
      <ul
        aria-label={label}
        data-figure-cards={inCards || undefined}
        className={cn(
          "grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))]",
          inCards
            ? "w-full gap-(--card-gap,0.875rem) [--figure-aside:calc(2*var(--card-room,1rem)+4px)]"
            : "-mx-2.5 w-[calc(100%+1.25rem)] gap-1",
          // On a phone they share its room as ever.
          widths && "@min-[28rem]:grid-cols-12",
        )}
      >
        {figures.map((figure, index) => (
          <Figure
            key={figure.column}
            figure={figure}
            inCard={inCards}
            spans={widths && { half: halves[index]!, full: spans[index]! }}
            open={(at, title) =>
              setBehind({
                at,
                title,
                property: figure.property,
                failure: figure.why === undefined ? undefined : figure.words,
                rows: figure.came ? rowsBehind(rows, figure.came, valuesOf) : [],
              })
            }
          />
        ))}
      </ul>
      {isCountAlone && !stays && !isTile && (
        <div>
          <p className="text-muted-foreground">{t("databases.view.countsRows")}</p>
          <AddTotal setup={setup} view={view} change={change} />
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
  inCard,
  spans,
  open,
}: {
  figure: ShownTotal;
  inCard: boolean;
  /** How much of the grid it takes, where its Page says how wide they are. */
  spans: { half: number; full: number } | null;
  open: (at: HTMLElement, title: string) => void;
}) {
  const { words, why, colour, came } = figure;
  const name = figureName(figure);
  const { standsOut, each } = use(StyleAround)?.figures ?? {};
  const isThis = (called: string) => fold(called) === fold(name);
  const own = each?.find((look) => isThis(look.name));
  const slot = own ? { figure: own.name } : standsOut != null && isThis(standsOut) && "figure";
  // A rule of the View says more than how the Page looks.
  const isOut = !colour && slot !== false;
  const says = words || "–";
  const isWords = figure.total === "values";
  return (
    <li
      className={cn(
        "@container min-w-0",
        !inCard && !spans && "max-w-96",
        spans &&
          "@min-[28rem]:col-[span_var(--half)_/_span_var(--half)] @min-[40rem]:col-[span_var(--full)_/_span_var(--full)]",
      )}
      style={spans ? ({ "--half": spans.half, "--full": spans.full } as CSSProperties) : undefined}
    >
      <button
        type="button"
        // While it waits there is nothing to show yet.
        disabled={came === undefined}
        aria-haspopup="dialog"
        title={why ?? (isWords ? words || undefined : undefined)}
        className={cn(
          "flex w-full flex-col items-start text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
          inCard ? "figure-card h-full" : "rounded-lg px-2.5 py-1.5 hover:bg-accent",
          colour && colouredFigure[colour],
          isOut && "figure-out",
        )}
        // One that is faint has no fill of its own.
        data-ruled={(colour && colour !== "faint") || undefined}
        style={isOut ? boxStyle(slot) : undefined}
        onClick={({ currentTarget }) => open(currentTarget, `${name}: ${says}`)}
      >
        <span
          className={cn(
            "flex max-w-full items-center text-figure",
            why === undefined && words ? "figure-number" : "text-muted-foreground",
          )}
          // The names under them stand in one line, however small a number is.
          style={{ fontSize: fitting(says), minHeight: "calc(var(--text-figure) * 1.2)" }}
        >
          <span
            className={cn(
              "min-w-0",
              // Words that are too long even when small go on in a second line.
              isWords ? "line-clamp-2 wrap-anywhere" : "truncate",
            )}
          >
            {says}
          </span>
        </span>
        <span className="max-w-full text-row wrap-anywhere text-muted-foreground">{name}</span>
        {why && <span className="text-xs wrap-anywhere text-muted-foreground">{why}</span>}
      </button>
    </li>
  );
}

/** The size at which it fits its place, down to that of the text: a digit is wider than a comma, and an emoji than both. */
const fitting = (words: string): string => {
  const ems = [...words].reduce((sum, sign) => sum + widthOf(sign), 0);
  return `clamp(var(--text-row), calc((100cqi - var(--figure-aside, 1.25rem)) / ${ems.toFixed(2)}), var(--text-figure))`;
};

const widthOf = (sign: string): number => {
  if (/[.,\s'’:]/.test(sign)) return 0.32;
  return /\p{Extended_Pictographic}/u.test(sign) ? 1.4 : 0.66;
};

function DrawFigures(of: ToDraw) {
  const { view, database, today, change, isTile, isFiltered, none } = of;
  const { fitting: rows, unsure } = of.rows;
  const { all } = useTotals({ view, database, fitting: rows, unsure, today });
  return (
    <>
      <ViewFigures
        key={view.id}
        label={view.name}
        view={view}
        database={database}
        figures={all}
        isTile={isTile}
        rows={rows}
        today={today}
        change={change}
      />
      {/* That there are none at all, the count says. */}
      {isFiltered && <NoRows why={none} />}
    </>
  );
}

export const figuresLayout: Layout = {
  stands: () => standsByNothing,
  through: withoutRows,
  Draw: DrawFigures,
};
