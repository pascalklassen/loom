// A row beside its list, in the card a chat has: its page, whole, with the way to the next
// row and the one before, so that a list is gone through without leaving it. What is done
// to it there counts as done at its place in the list, where it stays meanwhile.

import { pageTitle, type Page } from "@loom/contract";
import { inFigures, t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Link, useRouter } from "@tanstack/react-router";
import { ChevronDown, ChevronUp, Maximize2, Sparkles } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { shortcutLabel } from "../keyboard/shortcut-label.ts";
import { useSettings } from "../settings/settings-query.ts";
import { pageLink } from "../shell/links.ts";
import { SidePlace } from "../shell/side-place.tsx";
import { isUnfocused } from "../unfocused.ts";
import { tellsWhereOneIs } from "./at-view.ts";
import { titleIn } from "./new-row.tsx";
import { besideMark, closeRow, placeOf, stepRow, useOrders } from "./rows-beside.ts";

export function RowBeside({
  page,
  row,
  ask,
  menu,
  children,
}: {
  /** The Page its list stands on. */
  page: Page;
  row: Page;
  /** Opens a chat about the row. */
  ask: () => void;
  /** Its "…". */
  menu: ReactNode;
  children: ReactNode;
}) {
  const router = useRouter();
  const orders = useOrders();
  const place = placeOf(row.id, orders);
  const card = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // The next one starts at its top.
    card.current!.scrollTop = 0;
  }, [row.id]);
  useFocusWith(row.id, card);
  const open = t("databases.beside.openNamed", { title: pageTitle(row) });
  return (
    <div {...besideMark(row.id)} {...tellsWhereOneIs} className="contents">
      <SidePlace
        of="row"
        title={
          place?.at === undefined
            ? t("shell.row.name")
            : t("databases.beside.at", { at: inFigures(place.at), all: inFigures(place.all) })
        }
        floats
        close={() => closeRow(router, page)}
        actions={
          <>
            <Step by={-1} to={place?.previous} />
            <Step by={1} to={place?.next} />
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("databases.beside.ask")}
              title={t("databases.beside.ask")}
              onClick={ask}
            >
              <Sparkles />
            </Button>
            {/* On a phone it has the whole screen already. */}
            <Button variant="ghost" size="icon-sm" asChild className="max-md:hidden">
              <Link {...pageLink(row)} aria-label={open} title={t("databases.beside.open")}>
                <Maximize2 />
              </Link>
            </Button>
            {menu}
          </>
        }
      >
        <div
          ref={card}
          data-page-column=""
          tabIndex={-1}
          className="isolate min-h-0 flex-1 scroll-room-0 overflow-y-auto outline-none"
        >
          {children}
        </div>
      </SidePlace>
    </div>
  );
}

/** Without a row to go to it stays where it is, disabled, so that the others don't move. */
function Step({ by, to }: { by: -1 | 1; to: string | undefined }) {
  const router = useRouter();
  const keybindings = useSettings()?.keybindings;
  const words = t(by === 1 ? "databases.beside.next" : "databases.beside.previous");
  const keys = shortcutLabel(by === 1 ? "row.next" : "row.previous", keybindings);
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={words}
      title={keys ? `${words} (${keys})` : words}
      disabled={to === undefined}
      onClick={() => stepRow(router, by)}
    >
      {by === 1 ? <ChevronDown /> : <ChevronUp />}
    </Button>
  );
}

/**
 * The focus goes to the row as it opens, so that Tab goes on in it and Esc closes it, and
 * back to its place in the list as it closes. The list keeps that place in sight.
 */
function useFocusWith(rowId: string, card: RefObject<HTMLElement | null>): void {
  const shown = useRef(rowId);
  useEffect(() => {
    shown.current = rowId;
    // Once the View has drawn it.
    const drawn = requestAnimationFrame(() =>
      inList(rowId)?.scrollIntoView({ block: "nearest", inline: "nearest" }),
    );
    const { activeElement } = document;
    const isInCard = card.current!.closest("[data-side-place]")!.contains(activeElement);
    // A new one has the caret in its title by itself.
    if (!isInCard || isUnfocused()) card.current!.focus({ preventScroll: true });
    return () => cancelAnimationFrame(drawn);
  }, [rowId, card]);
  useEffect(
    () => () => {
      if (isUnfocused()) inList(shown.current)?.focus();
    },
    [],
  );
}

/** Its title in the View it was opened from, or in the first one that has it. */
function inList(rowId: string): HTMLElement | null {
  const { from } = useOrders.getState();
  return (from && titleIn(from, rowId)) || document.querySelector(`[data-row-title="${rowId}"]`);
}
