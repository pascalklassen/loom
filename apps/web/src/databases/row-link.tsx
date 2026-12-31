// The way to a row from a View: a press opens it beside its list or over it, as the View says,
// where there is a place for that, and else as a page. The address is that of its page, so a press with Ctrl, or
// "Copy link address", is about that. In a table a press on a title types it, as one on any
// other value there does, and "Open" at the end of its cell opens the row.

import { pageTitle, type Page, type RowOpening } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { touchSized } from "@loom/ui/lib/touch";
import { Link, useRouter } from "@tanstack/react-router";
import { use, type MouseEvent, type ReactNode } from "react";
import { notText } from "../find/drawn-text.ts";
import { pageLink } from "../shell/links.ts";
import { titleMark } from "./new-row.tsx";
import { OpeningSign } from "./opening-sign.tsx";
import { useRename } from "./rename-row.tsx";
import { RowsBeside, RowsOpen } from "./rows-beside.ts";
import { usePicking } from "./selected-rows.tsx";

/** How the row that shows beside its list is marked in it. */
const shownAs = {
  line: "scroll-my-12 aria-[current=true]:chosen-row",
  // It fills the card it is in, over the card's words.
  card: "aria-[current=true]:after:bg-chosen aria-[current=true]:[--muted-foreground:var(--foreground)]",
};

/** For a `Link` to a row that isn't its title there. */
export function useWayToRow(row: Page) {
  const beside = use(RowsBeside);
  const opens = use(RowsOpen);
  return {
    ...pageLink(row),
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      // A Database has rows of its own, which need the room.
      if (!beside || opens === "page" || row.database || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const view = event.currentTarget.closest<HTMLElement>("[data-view-frame]");
      beside.open(row.id, view?.dataset["viewFrame"] ?? null, opens);
    },
  };
}

/** The same without a link: opens a row of a View as its rows open. */
export function useOpenRow(viewId: string, opens: RowOpening): (row: Page) => void {
  const beside = use(RowsBeside);
  const router = useRouter();
  return (row) => {
    if (beside && opens !== "page" && !row.database) beside.open(row.id, viewId, opens);
    else void router.navigate(pageLink(row));
  };
}

export function RowLink({
  row,
  as,
  title,
  isTyped = false,
  className,
  children,
}: {
  row: Page;
  /** Whether it is a line, or lies over all of a card. */
  as: keyof typeof shownAs;
  title?: string | undefined;
  /** A press of the mouse types the title. Enter opens the row all the same, and so does a thumb. */
  isTyped?: boolean;
  className: string;
  children: ReactNode;
}) {
  const isShown = use(RowsBeside)?.shown === row.id;
  const rename = useRename(row);
  const picking = usePicking(row.id);
  const { onClick, ...way } = useWayToRow(row);
  return (
    <Link
      {...way}
      onClick={(event) => {
        if (picking?.press(event)) return;
        // One by a key, or by what reads the page aloud, counts no presses.
        const isMouse = event.detail > 0 && event.button === 0 && !touchSized();
        const isPlain = !event.metaKey && !event.ctrlKey && !event.altKey;
        if (!isTyped || !rename || !isMouse || !isPlain) return onClick(event);
        event.preventDefault();
        rename();
      }}
      onMouseDown={picking?.onMouseDown}
      {...titleMark(row.id)}
      title={title}
      // The row is dragged, not the way to it.
      draggable={false}
      aria-current={isShown || undefined}
      onKeyDown={(event) => {
        if (event.key === "F2" && rename) rename();
        else picking?.key(event);
      }}
      className={cn("group/title", className, shownAs[as])}
    >
      {children}
    </Link>
  );
}

/** Opens a row of a table under the pointer, where a press on its title types it. */
export function OpenRow({ row }: { row: Page }) {
  const way = useWayToRow(row);
  const opens = use(RowsBeside) && !row.database ? use(RowsOpen) : "page";
  if (!useRename(row)) return null;
  return (
    <span className="mr-1 hidden shrink-0 group-hover/row:flex touch:hidden">
      <Button asChild variant="outline" size="xs">
        <Link
          {...way}
          {...notText}
          data-open-row=""
          // Not one more stop in each row: Enter on the title does the same.
          tabIndex={-1}
          draggable={false}
          aria-label={t("databases.view.openRow", { row: pageTitle(row) })}
        >
          <OpeningSign opens={opens} />
          {t("common.open")}
        </Link>
      </Button>
    </span>
  );
}
