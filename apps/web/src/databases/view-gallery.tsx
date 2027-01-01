// A View as a gallery: its rows as cards side by side, as many as there is room for, each
// with the first picture in its Page, or else with the words that begins with.

import {
  cardSizes,
  pageTitle,
  type CardSize,
  type Page,
  type RowColour,
  type ViewGallery,
} from "@loom/contract";
import { t } from "@loom/language";
import { cn } from "@loom/ui/lib/class-names";
import type { ReactNode } from "react";
import { useAttachment } from "../attachments/attachment-query.ts";
import { notText } from "../find/drawn-text.ts";
import { useGlance } from "../pages/glance-query.ts";
import { RowIcon } from "../pages/page-icon.tsx";
import { standsByNothing, type Layout, type ShownRows, type ToDraw } from "./layout.ts";
import { NoRows } from "./no-rows.tsx";
import { RowBars } from "./row-bars.tsx";
import { RowButtons } from "./row-buttons.tsx";
import { colouredCard } from "./row-colours.ts";
import { useFactsAndBars } from "./row-facts.ts";
import { RowLink } from "./row-link.tsx";
import { RowMenu } from "./row-menu.tsx";
import { inARow } from "./rows-in-order.ts";
import { ShowMoreRows } from "./show-more-rows.tsx";
import { DropLine } from "./use-drag-order.tsx";
import type { RowOrder } from "./use-row-order.ts";
import { rowMark } from "./use-staying-row.ts";

/** A card is this wide at least, and as wide as the others of its line. */
const wide: Record<CardSize, string> = {
  small: "grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]",
  medium: "grid-cols-[repeat(auto-fill,minmax(14rem,1fr))]",
  large: "grid-cols-[repeat(auto-fill,minmax(20rem,1fr))]",
};
/** On a phone two stand side by side, or one alone. */
const narrowly: Record<CardSize, string> = {
  small: "grid-cols-2",
  medium: "grid-cols-2",
  large: "grid-cols-1",
};

export function ViewGalleryCards({
  label,
  rows,
  properties,
  valuesOf,
  waits,
  colourOf,
  today,
  order,
  gallery: { size, preview },
  narrow,
}: ShownRows & { gallery: ViewGallery; narrow: boolean }) {
  const saysOf = useFactsAndBars({ properties, valuesOf, waits, today });
  if (rows.length === 0) return null;
  return (
    <ul aria-label={label} className={cn("grid gap-3", (narrow ? narrowly : wide)[size])}>
      {rows.map((row) => {
        const { facts, bars } = saysOf(row.id);
        return (
          <GalleryCard
            key={row.id}
            row={row}
            facts={facts}
            bars={<RowBars properties={bars} values={valuesOf(row.id)} today={today} />}
            colour={colourOf(row.id)}
            order={order}
            preview={preview && <Preview row={row} />}
          >
            <RowButtons row={row} properties={properties} className="px-3 pb-3" />
          </GalleryCard>
        );
      })}
    </ul>
  );
}

/** All of it opens the row, but for its "…" and its Buttons. */
function GalleryCard({
  row,
  facts,
  bars,
  colour,
  order,
  preview,
  children,
}: {
  row: Page;
  facts: string[];
  /** Under them, its numbers that have a bar. */
  bars: ReactNode;
  colour: RowColour | null;
  order: RowOrder;
  preview: ReactNode;
  children: ReactNode;
}) {
  return (
    <li
      {...rowMark(row.id)}
      {...order.source(row.id)}
      {...order.target(row.id)}
      onKeyDown={order.onKeyDown(row.id)}
      className={cn(
        "relative flex",
        colour && colouredCard[colour],
        order.isDragged(row.id) && "opacity-50",
      )}
    >
      <DropLine edge={order.lineAt(row.id)} across />
      <div className="group/row relative flex min-w-0 flex-1 flex-col rounded-xl bg-popover shadow-card">
        {preview}
        <div className="flex items-start gap-1 py-1.5 pr-1.5 pl-3">
          <RowLink
            row={row}
            as="card"
            className="flex min-w-0 flex-1 flex-col gap-0.5 py-1 outline-none after:absolute after:inset-0 after:rounded-xl hover:after:bg-accent focus-visible:after:ring-2 focus-visible:after:ring-ring"
          >
            <span className="flex items-baseline gap-2 font-medium wrap-anywhere text-strong">
              {row.icon && <RowIcon icon={row.icon} />}
              {pageTitle(row)}
            </span>
            {facts.length > 0 && (
              <span className="line-clamp-3 text-xs wrap-anywhere text-muted-foreground">
                {facts.join(", ")}
              </span>
            )}
            {bars}
          </RowLink>
          {/* Over the way to its page, which fills the card. */}
          <span className="relative z-10">
            <RowMenu row={row} order={order} />
          </span>
        </div>
        {children}
      </div>
    </li>
  );
}

/** What stands over a card's title. It says nothing to a screen reader: the way to the Page does. */
function Preview({ row }: { row: Page }) {
  const glance = useGlance(row);
  return (
    <div
      aria-hidden
      {...notText}
      className="[container-type:size] aspect-3/2 overflow-hidden rounded-t-xl border-b bg-sidebar"
    >
      {glance?.picture ? (
        <Picture {...glance.picture} words={glance.words} />
      ) : (
        <FirstWords>{glance?.words}</FirstWords>
      )}
    </div>
  );
}

/** As many whole lines as have room. */
const FirstWords = ({ children }: { children: string | undefined }) => (
  <p className="mx-3 mt-2.5 max-h-[round(down,100cqh-1.25rem,1lh)] overflow-hidden text-xs whitespace-pre-line text-muted-foreground">
    {children}
  </p>
);

/** One that is missing leaves its place to the words. */
function Picture({ id, name, words }: { id: string; name: string; words: string }) {
  const { url } = useAttachment(id, name);
  if (!url) return <FirstWords>{words}</FirstWords>;
  return (
    <img src={url} alt="" loading="lazy" draggable={false} className="size-full object-cover" />
  );
}

function DrawGallery({ view, rows, shown, narrow, broken, none }: ToDraw) {
  return (
    <>
      {broken}
      <ViewGalleryCards {...shown} gallery={view.gallery} narrow={narrow} />
      <NoRows why={none} />
      <ShowMoreRows of={view.id} hidden={rows.hidden} atOnce={rows.atOnce} />
    </>
  );
}

export const galleryLayout: Layout = {
  stands: () => ({ ...standsByNothing, isLaidOut: true }),
  through: inARow,
  isAcross: true,
  settings: ({ view: { gallery }, change }) => [
    {
      label: t("databases.view.cardSize"),
      choices: cardSizes.map((size) => ({
        label: t(`databases.view.cardSizes.${size}`),
        picked: size === gallery.size,
        run: () => size !== gallery.size && change({ gallery: { ...gallery, size } }),
      })),
    },
    {
      label: t("databases.view.preview"),
      picked: gallery.preview,
      run: () => change({ gallery: { ...gallery, preview: !gallery.preview } }),
    },
  ],
  Draw: DrawGallery,
};
