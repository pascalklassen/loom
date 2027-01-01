// A View as a feed: its rows one under the other as in a journal, each with the beginning of
// its Page to read. The title and "Read on" lead to the whole of it.

import { pageTitle, type Page, type RowColour } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { PageOfTextContext } from "../pages/linked.ts";
import { MarkedText } from "../pages/marked-text.tsx";
import { useOpening } from "../pages/opening-query.ts";
import { RowIcon } from "../pages/page-icon.tsx";
import { standsByNothing, type Layout, type ShownRows, type ToDraw } from "./layout.ts";
import { NoRows } from "./no-rows.tsx";
import { RowBars } from "./row-bars.tsx";
import { RowButtons } from "./row-buttons.tsx";
import { colouredListRow } from "./row-colours.ts";
import { useFactsAndBars } from "./row-facts.ts";
import { RowHandle } from "./row-handle.tsx";
import { RowLink, useWayToRow } from "./row-link.tsx";
import { RowMenu } from "./row-menu.tsx";
import { inARow } from "./rows-in-order.ts";
import { ShowMoreRows } from "./show-more-rows.tsx";
import { DropLine } from "./use-drag-order.tsx";
import type { RowOrder } from "./use-row-order.ts";
import { rowMark } from "./use-staying-row.ts";
import { fewAtOnce } from "./use-view-rows.ts";

export function ViewFeed({
  label,
  rows,
  properties,
  valuesOf,
  waits,
  colourOf,
  today,
  order,
}: ShownRows) {
  const saysOf = useFactsAndBars({ properties, valuesOf, waits, today });
  if (rows.length === 0) return null;
  return (
    // As wide as the text of a Page.
    <ul aria-label={label} className="flex w-full max-w-172 flex-col border-t">
      {rows.map((row) => {
        const { facts, bars } = saysOf(row.id);
        return (
          <Post
            key={row.id}
            row={row}
            facts={facts}
            bars={<RowBars properties={bars} values={valuesOf(row.id)} today={today} />}
            colour={colourOf(row.id)}
            order={order}
          >
            <RowButtons row={row} properties={properties} />
          </Post>
        );
      })}
    </ul>
  );
}

function Post({
  row,
  facts,
  bars,
  colour,
  order,
  children,
}: {
  row: Page;
  facts: string[];
  /** Under them, its numbers that have a bar. */
  bars: ReactNode;
  colour: RowColour | null;
  order: RowOrder;
  children: ReactNode;
}) {
  const { doc, goesOn } = useOpening(row);
  const title = pageTitle(row);
  const toRow = useWayToRow(row);
  const source = order.source(row.id);
  return (
    <li
      {...rowMark(row.id)}
      {...order.target(row.id)}
      onKeyDown={order.onKeyDown(row.id)}
      className={cn(
        "group/row relative flex flex-col gap-3 border-b py-6",
        colour && colouredListRow[colour],
        order.isDragged(row.id) && "opacity-50",
      )}
    >
      <DropLine edge={order.lineAt(row.id)} />
      {/* It is dragged by this, so that the words under it can be picked. */}
      <div {...source} className="relative flex items-start gap-1">
        {source.onPointerDown && <RowHandle className="top-0 -left-6.5" />}
        <RowLink
          row={row}
          as="line"
          className="-mx-2 -my-1 flex min-w-0 flex-1 flex-col gap-1 rounded-lg px-2 py-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex items-baseline gap-2 text-workspace-title wrap-anywhere text-strong">
            {row.icon && <RowIcon icon={row.icon} />}
            {title}
          </span>
          {facts.length > 0 && (
            <span className="text-xs wrap-anywhere text-muted-foreground">{facts.join(", ")}</span>
          )}
          {bars}
        </RowLink>
        <span className="ml-2">
          <RowMenu row={row} order={order} />
        </span>
      </div>
      {children}
      {doc && (
        <PageOfTextContext value={row.id}>
          {/* What it says is fixed there: another text is another one. */}
          <MarkedText
            key={JSON.stringify(doc.toJSON())}
            text={{ doc, marks: [] }}
            label={title}
            isCompact
          />
        </PageOfTextContext>
      )}
      {goesOn && (
        <Button asChild variant="ghost" size="sm" className="-ml-2.5 self-start touch:-ml-3.5">
          <Link {...toRow} aria-label={t("databases.view.readOnIn", { title })}>
            {t("databases.view.readOn")}
          </Link>
        </Button>
      )}
    </li>
  );
}

function DrawFeed({ view, rows, shown, broken, none }: ToDraw) {
  return (
    <>
      {broken}
      <ViewFeed {...shown} />
      <NoRows why={none} />
      <ShowMoreRows of={view.id} hidden={rows.hidden} atOnce={rows.atOnce} inLine />
    </>
  );
}

export const feedLayout: Layout = {
  stands: () => ({ ...standsByNothing, isLaidOut: true }),
  through: inARow,
  // Each row has a text of its own to draw.
  atOnce: fewAtOnce,
  Draw: DrawFeed,
};
