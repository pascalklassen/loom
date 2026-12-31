// Rows beside their list, or over it in the center: which one shows is in the address of the Page its View stands on
// (`?row=`, `&rowIn=center`), so Back, a reload and a link work on it as on any place. The Views say in
// which order their rows stand, for the step to the next one and the one before.

import type { Page, RowOpening } from "@loom/contract";
import type { AnyRouter } from "@tanstack/react-router";
import { createContext, use, useEffect, useEffectEvent } from "react";
import { create } from "zustand";
import { withBeside } from "../pages/page-place.ts";
import type { PageSearch } from "../search.ts";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** This step only opened a row beside the Page: closing it goes one back. */
    openedRow?: boolean;
  }
}

/** The ways a row opens without leaving its list. */
export type BesideOpening = Exclude<RowOpening, "page">;

/** For the Views on an open Page: where their rows open. */
export interface PlaceBeside {
  /** The row that shows there. */
  shown: string | undefined;
  open: (rowId: string, viewId: string | null, opens: BesideOpening) => void;
}

/** Null where there is no place beside, as in a row that stands there itself: a row opens as a page. */
export const RowsBeside = createContext<PlaceBeside | null>(null);

/** How the rows of the View around it open, where there is such a place. */
export const RowsOpen = createContext<RowOpening>("side");

/** Marks what shows a row beside its list. */
export const besideMark = (rowId: string) => ({ "data-row-beside": rowId });

/** The row that stands beside a list and holds this element. */
export const rowBesideOf = (element: Element | null): string | undefined =>
  element?.closest<HTMLElement>("[data-row-beside]")?.dataset["rowBeside"];

interface Order {
  /** The rows as they stand now. */
  now: readonly string[];
  /** As they last stood with the one that shows beside them, which may fit its View no more. */
  withShown: readonly string[];
}

/** How the rows of a View open, and the way to change that. */
export interface ViewOpening {
  view: string;
  opens: RowOpening;
  set: (to: RowOpening) => void;
}

interface Orders {
  /** By the View's id. */
  of: Readonly<Record<string, Order | undefined>>;
  /** The same way; a View that stays as it is set up isn't in it. */
  openings: Readonly<Record<string, ViewOpening | undefined>>;
  /** The View whose row was opened last. */
  from: string | null;
}

export const useOrders = create<Orders>()(() => ({
  of: {},
  openings: {},
  from: null,
}));

/** Says in which order the rows of a View stand, as long as it shows on a Page they open beside. */
export function useTellOrder(viewId: string, rows: readonly string[]): void {
  const beside = use(RowsBeside);
  const isTold = beside !== null;
  const shown = beside?.shown;
  const ids = rows.join(" ");
  useEffect(() => {
    if (!isTold) return;
    const now = ids === "" ? [] : ids.split(" ");
    useOrders.setState(({ of }) => {
      const before = of[viewId]?.withShown;
      const isLost = shown !== undefined && !now.includes(shown) && before?.includes(shown);
      return { of: { ...of, [viewId]: { now, withShown: isLost ? before! : now } } };
    });
  }, [isTold, viewId, ids, shown]);
  useEffect(
    () => () => useOrders.setState(({ of }) => ({ of: { ...of, [viewId]: undefined } })),
    [viewId],
  );
}

/** Says how the rows of a View open, for the menu over one that is open. */
export function useTellOpening(
  viewId: string,
  { view, opens, set, stays }: ViewOpening & { stays: boolean },
): void {
  const isTold = use(RowsBeside) !== null && !stays;
  const change = useEffectEvent(set);
  useEffect(() => {
    if (!isTold) return;
    const tell = (opening: ViewOpening | undefined) =>
      useOrders.setState(({ openings }) => ({ openings: { ...openings, [viewId]: opening } }));
    tell({ view, opens, set: (to) => change(to) });
    return () => tell(undefined);
  }, [isTold, viewId, view, opens]);
}

/** Where a row stands in the View it was opened from, or else in the first one that has it. */
export interface RowPlace {
  /** From 1; undefined while it doesn't fit that View. */
  at: number | undefined;
  all: number;
  previous: string | undefined;
  next: string | undefined;
}

/** The View a row was opened from, or else the first one that has it. */
function viewWith(rowId: string, { of, from }: Orders): string | undefined {
  const holds = (viewId: string) => of[viewId]?.withShown.includes(rowId);
  return from !== null && holds(from) ? from : Object.keys(of).find(holds);
}

export function openingFor(rowId: string, orders: Orders): ViewOpening | undefined {
  const viewId = viewWith(rowId, orders);
  return viewId === undefined ? undefined : orders.openings[viewId];
}

export function placeOf(rowId: string, orders: Orders): RowPlace | null {
  const viewId = viewWith(rowId, orders);
  const order = viewId === undefined ? undefined : orders.of[viewId];
  if (!order) return null;
  const { now, withShown } = order;
  const index = withShown.indexOf(rowId);
  const isThere = (id: string) => now.includes(id);
  return {
    at: isThere(rowId) ? now.indexOf(rowId) + 1 : undefined,
    all: now.length,
    previous: withShown.slice(0, index).findLast(isThere),
    next: withShown.slice(index + 1).find(isThere),
  };
}

const searchOf = (router: AnyRouter): PageSearch => router.state.location.search;

/** How the row that shows is open. */
export const openedIn = (router: AnyRouter): BesideOpening => searchOf(router).rowIn ?? "side";

/** Shows a row beside the Page or over it: a step Back can undo, unless one shows there already. */
export function openRow(
  router: AnyRouter,
  page: Pick<Page, "id">,
  rowId: string,
  viewId: string | null,
  opens: BesideOpening,
): void {
  useOrders.setState({ from: viewId });
  showRow(router, page, rowId, opens);
}

/** Has the row that shows go on in the other way, as long as it is open. */
export function turnRow(router: AnyRouter, page: Pick<Page, "id">, to: BesideOpening): void {
  const { row } = searchOf(router);
  if (row !== undefined) showRow(router, page, row, to);
}

function showRow(
  router: AnyRouter,
  page: Pick<Page, "id">,
  rowId: string,
  opens: BesideOpening,
): void {
  const { row } = searchOf(router);
  if (row === rowId && openedIn(router) === opens) return;
  const replace = row !== undefined;
  void router.navigate({
    ...withBeside(router, page, { row: rowId, ...(opens === "center" ? { rowIn: opens } : {}) }),
    replace,
    state: replace ? true : { openedRow: true },
  });
}

/** Closes it: Back, where that only undoes its opening. */
export function closeRow(router: AnyRouter, page: Pick<Page, "id">): void {
  if (router.state.location.state.openedRow) router.history.back();
  else void router.navigate({ ...withBeside(router, page, {}), replace: true });
}

/** The row a step leads to from the one that shows beside the Page, if any. */
export function rowBy(router: AnyRouter, by: -1 | 1): string | undefined {
  const { row, history }: PageSearch = searchOf(router);
  if (row === undefined || history !== undefined) return undefined;
  const place = placeOf(row, useOrders.getState());
  return by === 1 ? place?.next : place?.previous;
}

/** Goes on to the next row of the list, or to the one before. */
export function stepRow(router: AnyRouter, by: -1 | 1): void {
  const { pageId } = (router.state.matches.at(-1)?.params ?? {}) as { pageId?: string };
  const row = rowBy(router, by);
  if (pageId && row) showRow(router, { id: pageId }, row, openedIn(router));
}
