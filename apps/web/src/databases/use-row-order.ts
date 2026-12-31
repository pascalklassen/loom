// The one order by hand a Database's rows have, which every View without a sorting
// shows: by dragging a row, by Alt+↑ and Alt+↓ in it, or from its "…". Where a View shows
// sub-items, a row that is dragged goes under the same row as those it is dropped among.

import type { BesidePage, Page } from "@loom/contract";
import { t } from "@loom/language";
import { useQueryClient } from "@tanstack/react-query";
import { use, type KeyboardEvent, type PointerEvent } from "react";
import { movePageTo } from "../pages/pages-query.ts";
import { inView } from "./at-view.ts";
import { setValue } from "./database-query.ts";
import { OnlyToRead } from "./only-to-read.ts";
import { stepped, useDragOrder, useFocusAfter, type DragOrder } from "./use-drag-order.tsx";
import type { SubItems } from "./use-sub-items.ts";

export interface RowOrder extends DragOrder {
  source: (id: string) => ReturnType<DragOrder["source"]> & {
    onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  };
  /** How deep the row would stand that is dropped at the line this one has. */
  depthAt: (id: string) => number;
  /** Why a row can't go one up or down, or null. */
  withheld: (id: string, by: 1 | -1) => string | null;
  step: (id: string, by: 1 | -1) => void;
  /** For what a row stands in. */
  onKeyDown: (id: string) => (event: KeyboardEvent) => void;
}

/** Words are picked with the pointer in a field, not the row it stands in. */
export const notFromFields = (source: ReturnType<DragOrder["source"]>) => ({
  ...source,
  onPointerDown: ({ currentTarget, target }: PointerEvent<HTMLElement>) => {
    currentTarget.draggable = source.draggable && !(target instanceof HTMLInputElement);
  },
});

const after = (beside: string): BesidePage => ({ beside, edge: "after" });

export function useRowOrder({
  rows,
  next,
  sorted,
  placed,
  across = false,
  sub = null,
}: {
  /** Those that show. */
  rows: readonly Page[];
  /** The one after them, which "Show more" would show. */
  next: string | null;
  /** Whether the View sorts them. */
  sorted: boolean;
  /** One of them was put in front of another, or with null last of all there are. */
  placed: (id: string, before: string | null) => void;
  /** They stand side by side, as cards do. */
  across?: boolean;
  /** Where the View shows sub-items, a row goes among those that stand under the same one. */
  sub?: SubItems | null;
}): RowOrder {
  const queryClient = useQueryClient();
  const onlyToRead = use(OnlyToRead);
  const ids = rows.map(({ id }) => id);
  const focusAfter = useFocusAfter(ids);
  /** Among its siblings, or where it is dropped: then it stands under what the ones there do. */
  const placeAmong = ({
    siblingsOf,
    isWithin,
    valueBeside,
    placeOf,
    by: parent,
    stay,
  }: SubItems) => {
    const nextOf = (id: string) =>
      ids.slice(ids.indexOf(id)).find((each) => !isWithin(each, id)) ?? next;
    const put = (id: string, to: BesidePage, value?: string[] | null) => {
      stay(id, to);
      if (value === undefined) void movePageTo(queryClient, id, to);
      else void setValue(queryClient, placeOf(id)!.row, parent, value, to);
    };
    return {
      stays: (id: string, before: string | null) => {
        const at = before ?? next;
        if (at !== null && isWithin(at, id)) return true;
        return at === nextOf(id) && valueBeside(id, at) === undefined;
      },
      place: (id: string, before: string | null) => {
        const at = before ?? next;
        // Under all that show, by itself: the last of those that stand so is somewhere above.
        const last = ids.findLast((each) => each !== id && placeOf(each)?.parent === null);
        const to = at ? { beside: at, edge: "before" as const } : last && after(last);
        if (to) put(id, to, valueBeside(id, at));
      },
      stepOf: (id: string, by: 1 | -1) => {
        const siblings = siblingsOf(id);
        const beside = siblings[siblings.indexOf(id) + by];
        if (beside === undefined) return undefined;
        return () => put(id, by === 1 ? after(beside) : { beside, edge: "before" });
      },
    };
  };
  const among = sub && placeAmong(sub);
  const place = (id: string, before: string | null) => {
    if (among) return among.place(id, before);
    placed(id, before ?? next);
    void movePageTo(
      queryClient,
      id,
      before === null ? { beside: ids.at(-1)!, edge: "after" } : { beside: before, edge: "before" },
    );
  };
  const withheld = (id: string, by: 1 | -1) => {
    if (sorted) return t("databases.view.sorted");
    if (among) {
      if (among.stepOf(id, by)) return null;
      return t(by === -1 ? "databases.view.firstOnLevel" : "databases.view.lastOnLevel");
    }
    if (stepped(ids, id, by) !== undefined) return null;
    if (by === -1) return t("databases.view.first");
    return next ? t("databases.view.lastShown") : t("databases.view.last");
  };
  const step = (id: string, by: 1 | -1) => {
    if (withheld(id, by) !== null) return;
    const line = inView(`[data-row="${id}"]`);
    const { activeElement } = document;
    focusAfter(() =>
      line?.contains(activeElement)
        ? (activeElement as HTMLElement)
        : line?.querySelector<HTMLElement>("[data-row-more]"),
    );
    if (among) among.stepOf(id, by)!();
    else place(id, stepped(ids, id, by)!);
  };
  const drag = useDragOrder({ ids, across, withheld: sorted, stays: among?.stays, place });
  return {
    ...drag,
    source: (id) => notFromFields(drag.source(id)),
    depthAt: (id) => {
      const beside = drag.lineAt(id) === "end" ? next : id;
      return (beside !== null && sub?.placeOf(beside)?.depth) || 0;
    },
    withheld,
    step,
    onKeyDown: (id) => (event) => {
      const by = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
      const goes = { ArrowRight: sub?.goUnder, ArrowLeft: sub?.goOut }[event.key];
      // In a field the keys are the field's.
      if (onlyToRead || !event.altKey || event.target instanceof HTMLInputElement) return;
      if (!by && !goes) return;
      event.preventDefault();
      if (by) step(id, by);
      else goes?.(id);
    },
  };
}
