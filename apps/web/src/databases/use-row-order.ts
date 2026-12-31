// The one order by hand a Database's rows have, which every View without a sorting
// shows: by dragging a row, by Alt+↑ and Alt+↓ in it, or from its "…".

import type { Page } from "@loom/contract";
import { t } from "@loom/language";
import { useQueryClient } from "@tanstack/react-query";
import { use, type KeyboardEvent, type PointerEvent } from "react";
import { movePageTo } from "../pages/pages-query.ts";
import { inView } from "./at-view.ts";
import { OnlyToRead } from "./only-to-read.ts";
import { stepped, useDragOrder, useFocusAfter, type DragOrder } from "./use-drag-order.tsx";

export interface RowOrder extends DragOrder {
  source: (id: string) => ReturnType<DragOrder["source"]> & {
    onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  };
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

export function useRowOrder({
  rows,
  next,
  sorted,
  placed,
  across = false,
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
}): RowOrder {
  const queryClient = useQueryClient();
  const onlyToRead = use(OnlyToRead);
  const ids = rows.map(({ id }) => id);
  const focusAfter = useFocusAfter(ids);
  const place = (id: string, before: string | null) => {
    placed(id, before ?? next);
    void movePageTo(
      queryClient,
      id,
      before === null ? { beside: ids.at(-1)!, edge: "after" } : { beside: before, edge: "before" },
    );
  };
  const withheld = (id: string, by: 1 | -1) => {
    if (sorted) return t("databases.view.sorted");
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
    place(id, stepped(ids, id, by)!);
  };
  const drag = useDragOrder({ ids, across, withheld: sorted, place });
  return {
    ...drag,
    source: (id) => notFromFields(drag.source(id)),
    withheld,
    step,
    onKeyDown: (id) => (event) => {
      const by = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
      // In a field the keys are the field's.
      if (onlyToRead || !event.altKey || !by || event.target instanceof HTMLInputElement) return;
      event.preventDefault();
      step(id, by);
    },
  };
}
