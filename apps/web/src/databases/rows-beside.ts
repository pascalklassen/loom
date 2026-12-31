// Rows beside their list: which one shows is in the address of the Page its View stands on
// (`?row=`), so Back, a reload and a link work on it as on any place. The Views say in
// which order their rows stand, for the step to the next one and the one before.

import type { Page } from "@loom/contract";
import type { AnyRouter } from "@tanstack/react-router";
import { createContext, use, useEffect } from "react";
import { create } from "zustand";
import { withBeside } from "../pages/page-place.ts";
import type { PageSearch } from "../search.ts";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** This step only opened a row beside the Page: closing it goes one back. */
    openedRow?: boolean;
  }
}

/** For the Views on an open Page: where their rows open. */
export interface PlaceBeside {
  /** The row that shows there. */
  shown: string | undefined;
  open: (rowId: string, viewId: string | null) => void;
}

/** Null where there is no place beside, as in a row that stands there itself: a row opens as a page. */
export const RowsBeside = createContext<PlaceBeside | null>(null);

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

interface Orders {
  /** By the View's id. */
  of: Readonly<Record<string, Order | undefined>>;
  /** The View whose row was opened last. */
  from: string | null;
}

export const useOrders = create<Orders>()(() => ({ of: {}, from: null }));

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

/** Where a row stands in the View it was opened from, or else in the first one that has it. */
export interface RowPlace {
  /** From 1; undefined while it doesn't fit that View. */
  at: number | undefined;
  all: number;
  previous: string | undefined;
  next: string | undefined;
}

export function placeOf(rowId: string, { of, from }: Orders): RowPlace | null {
  const holds = (order: Order | undefined) => order?.withShown.includes(rowId);
  const own = from === null ? undefined : of[from];
  const order = holds(own) ? own : Object.values(of).find(holds);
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

/** Shows a row beside the Page: a step Back can undo, unless one shows there already. */
export function openRow(
  router: AnyRouter,
  page: Pick<Page, "id">,
  rowId: string,
  viewId: string | null,
): void {
  useOrders.setState({ from: viewId });
  showRow(router, page, rowId);
}

function showRow(router: AnyRouter, page: Pick<Page, "id">, rowId: string): void {
  const { row } = searchOf(router);
  if (row === rowId) return;
  const replace = row !== undefined;
  void router.navigate({
    ...withBeside(router, page, { row: rowId }),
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
  if (pageId && row) showRow(router, { id: pageId }, row);
}
