// A row beside its list, in the panel a chat has, or over it in the center: its page, whole, with the way to the next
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
import { pageScroller } from "../pages/page-find.tsx";
import { CenterPlace } from "../shell/center-place.tsx";
import { SidePlace } from "../shell/side-place.tsx";
import { useWideScreen } from "../shell/use-wide-screen.ts";
import { isUnfocused } from "../unfocused.ts";
import { tellsWhereOneIs } from "./at-view.ts";
import { titleIn } from "./new-row.tsx";
import { OpeningMenu } from "./opening-menu.tsx";
import {
  besideMark,
  closeRow,
  placeOf,
  stepRow,
  useOrders,
  type BesideOpening,
  type RowPlace,
} from "./rows-beside.ts";

export function RowBeside({
  page,
  row,
  opens,
  ask,
  menu,
  children,
}: {
  /** The Page its list stands on. */
  page: Page;
  row: Page;
  /** Beside its list, or over it. */
  opens: BesideOpening;
  /** Opens a chat about the row. */
  ask: () => void;
  /** Its "…". */
  menu: ReactNode;
  children: ReactNode;
}) {
  const router = useRouter();
  const orders = useOrders();
  const place = placeOf(row.id, orders);
  const wide = useWideScreen();
  const Place = opens === "center" ? CenterPlace : SidePlace;
  const open = t("databases.beside.openNamed", { title: pageTitle(row) });
  return (
    <div {...besideMark(row.id)} {...tellsWhereOneIs} className="contents">
      <Place
        of="row"
        title={whereItIs(place)}
        close={() => closeRow(router, page)}
        lead={
          <>
            {/* On a phone it has the whole screen already. */}
            {wide && (
              <>
                <Button variant="ghost" size="icon-sm" asChild>
                  <Link {...pageLink(row)} aria-label={open} title={t("databases.beside.open")}>
                    <Maximize2 />
                  </Link>
                </Button>
                <OpeningMenu page={page} row={row} now={opens} />
              </>
            )}
            <Step by={-1} to={place?.previous} />
            <Step by={1} to={place?.next} />
          </>
        }
        actions={
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("databases.beside.ask")}
              title={t("databases.beside.ask")}
              onClick={ask}
            >
              <Sparkles />
            </Button>
            {menu}
          </>
        }
      >
        <Body rowId={row.id} another={place?.next ?? place?.previous}>
          {children}
        </Body>
      </Place>
    </div>
  );
}

function Body({
  rowId,
  another,
  children,
}: {
  rowId: string;
  /** Where the list goes on if this one is deleted. */
  another: string | undefined;
  children: ReactNode;
}) {
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // The next one starts at its top.
    body.current!.scrollTop = 0;
  }, [rowId]);
  useFocusWith(rowId, another, body);
  return (
    <div
      ref={body}
      data-page-column=""
      tabIndex={-1}
      className="isolate min-h-0 flex-1 scroll-room-0 overflow-y-auto outline-none"
    >
      {children}
    </div>
  );
}

function whereItIs(place: RowPlace | null): string {
  if (!place) return t("shell.row.name");
  const { at, all } = place;
  if (at === undefined) return t("databases.beside.fitsNoMore");
  return t("databases.beside.at", { at: inFigures(at), all: inFigures(all) });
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
 * back to its place in the list as it closes, or to that of `another` if it was deleted. The
 * list keeps that place in sight.
 */
function useFocusWith(
  rowId: string,
  another: string | undefined,
  body: RefObject<HTMLElement | null>,
): void {
  const last = useRef({ rowId, another });
  useEffect(() => {
    last.current = { rowId, another };
  }, [rowId, another]);
  useEffect(() => {
    const beside = body.current!.closest<HTMLElement>("[data-side-place]")!;
    // Once the View has drawn it.
    const drawn = requestAnimationFrame(() => {
      const title = inList(rowId);
      if (title) bringInSight(title, beside);
    });
    const { activeElement } = document;
    const isInPanel = beside.contains(activeElement);
    // A new one has the caret in its title by itself.
    if (!isInPanel || isUnfocused()) body.current!.focus({ preventScroll: true });
    return () => cancelAnimationFrame(drawn);
  }, [rowId, body]);
  useEffect(
    () => () => {
      if (!isUnfocused()) return;
      const { rowId: left, another: next } = last.current;
      (inList(left) ?? (next === undefined ? null : inList(next)))?.focus();
    },
    [],
  );
}

/** So much of a title has to show, in pixels, for it to be in sight. */
const enough = 96;

/** The Page goes sideways only for what starts under the panel, as in a gallery: else it stays. */
function bringInSight(title: HTMLElement, beside: HTMLElement): void {
  const page = pageScroller(title);
  const { scrollLeft } = page;
  const { left } = title.getBoundingClientRect();
  const seen = page.getBoundingClientRect();
  // One in the center lies over the Page anywhere, and takes no room from it.
  const end = beside.matches("[role=dialog]") ? seen.right : beside.getBoundingClientRect().left;
  const isInSight = left >= seen.left && left + enough <= end;
  title.scrollIntoView({ block: "nearest", inline: "nearest" });
  if (isInSight) page.scrollLeft = scrollLeft;
}

/** Its title in the View it was opened from, or in the first one that has it. */
function inList(rowId: string): HTMLElement | null {
  const { from } = useOrders.getState();
  return (from && titleIn(from, rowId)) || document.querySelector(`[data-row-title="${rowId}"]`);
}
