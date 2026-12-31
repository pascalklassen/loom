// The way to a row from a View: a press opens it beside its list, where there is a place
// for that, and else as a page. The address is that of its page, so a press with Ctrl, or
// "Copy link address", is about that.

import type { Page } from "@loom/contract";
import { cn } from "@loom/ui/lib/class-names";
import { Link } from "@tanstack/react-router";
import { use, type MouseEvent, type ReactNode } from "react";
import { pageLink } from "../shell/links.ts";
import { titleMark } from "./new-row.tsx";
import { RowRenames } from "./rename-row.tsx";
import { RowsBeside } from "./rows-beside.ts";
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
  return {
    ...pageLink(row),
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      // A Database has rows of its own, which need the room.
      if (!beside || row.database || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const view = event.currentTarget.closest<HTMLElement>("[data-view-frame]");
      beside.open(row.id, view?.dataset["viewFrame"] ?? null);
    },
  };
}

export function RowLink({
  row,
  as,
  title,
  className,
  children,
}: {
  row: Page;
  /** Whether it is a line, or lies over all of a card. */
  as: keyof typeof shownAs;
  title?: string | undefined;
  className: string;
  children: ReactNode;
}) {
  const isShown = use(RowsBeside)?.shown === row.id;
  const renames = use(RowRenames);
  const picking = usePicking(row.id);
  const { onClick, ...way } = useWayToRow(row);
  return (
    <Link
      {...way}
      onClick={(event) => {
        if (!picking?.press(event)) onClick(event);
      }}
      onMouseDown={picking?.onMouseDown}
      {...titleMark(row.id)}
      title={title}
      // The row is dragged, not the way to it.
      draggable={false}
      aria-current={isShown || undefined}
      onKeyDown={(event) => {
        if (event.key === "F2" && !row.locked) renames?.start(row.id);
        else picking?.key(event);
      }}
      className={cn("group/title", className, shownAs[as])}
    >
      {children}
    </Link>
  );
}
