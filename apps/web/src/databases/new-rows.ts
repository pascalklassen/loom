// The rows that New opened, for as long as nothing is known to be written in them. One that is
// closed as it was made goes again, as if New hadn't been pressed. The server says whether it
// is still as it was (`page.discard`): what is typed here may have reached it from elsewhere.

import { MutationObserver, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useRouter, type AnyRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { startAt } from "../pages/pages-query.ts";
import { allSent } from "../pages/unsent-store.ts";
import { orpc } from "../rpc/client.ts";
import { addressOf, useWindowTabs } from "../shell/window-tabs.ts";
import { isUnfocused } from "../unfocused.ts";
import type { Remembered } from "./ways-back.ts";

interface NewRow {
  /** Making it is the last thing the person did in its Database, for Ctrl+Z. */
  act: Remembered;
  /** What it was started with, which has the focus again once it is closed. */
  from: HTMLElement;
  /** In how many places of this window it shows. */
  open: number;
}
const asMade = new Map<string, NewRow>();

/** Says that this row opens to be written, and goes again if nothing is. */
export function opensNew(row: { id: string; title: string }, by: Pick<NewRow, "act" | "from">) {
  asMade.set(row.id, { ...by, open: 0 });
  startAt(row.id, row.title === "" ? "title" : "text");
}

/** Something was done with this row that leads to it: it stays, whatever it says. */
export const staysNow = (rowId: string): void => void asMade.delete(rowId);

/** Has a new row go again as this, which shows it, closes. */
export function useGoesAsItCame(pageId: string): void {
  const queryClient = useQueryClient();
  const router = useRouter();
  useEffect(() => {
    const row = asMade.get(pageId);
    if (!row) return;
    row.open += 1;
    return () => {
      row.open -= 1;
      // It may only go on elsewhere, as from beside its list to its own page.
      setTimeout(() => void discardUnwritten(queryClient, router, pageId));
    };
  }, [queryClient, router, pageId]);
}

/** Lets go of a new row that shows nowhere in this window, if nothing was written in it. */
export async function discardUnwritten(
  queryClient: QueryClient,
  router: AnyRouter,
  rowId: string,
): Promise<void> {
  const row = asMade.get(rowId);
  if (!row || row.open > 0 || router.state.location.href.includes(rowId)) return;
  if (useWindowTabs.getState().tabs.some((tab) => addressOf(tab).includes(rowId))) {
    // Another tab is still at it, and may be closed without showing it again.
    const over = useWindowTabs.subscribe(() => {
      over();
      void discardUnwritten(queryClient, router, rowId);
    });
    return;
  }
  asMade.delete(rowId);
  const goes = (await allSent(rowId)) && (await discard(queryClient, rowId));
  if (goes) row.act.forget();
  const { activeElement } = document;
  const isAtIt = goes && activeElement?.closest(`[data-row="${rowId}"]`);
  if (isAtIt || isUnfocused()) row.from.focus();
}

/** Whether it went. Without a connection it stays, which loses nothing. */
async function discard(queryClient: QueryClient, pageId: string): Promise<boolean> {
  const discarding = new MutationObserver(
    queryClient,
    orpc.page.discard.mutationOptions({ networkMode: "always" }),
  );
  try {
    return (await discarding.mutate({ pageId })).discarded;
  } catch {
    return false;
  }
}
