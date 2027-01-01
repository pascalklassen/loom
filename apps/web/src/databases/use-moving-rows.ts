// How a row goes to another place in a View, the same whichever layout sends it there and
// however: it stays in sight where the person put it, all of it is written as one act, and
// what is refused goes back whole. Where it goes is for each layout to say: beside another
// row (use-row-order.ts), under one (use-sub-items.ts), into a column or a group
// (use-card-moves.ts) or to a day (use-day-moves.tsx).

import type { BesidePage, Page, Property, StoredValue } from "@loom/contract";
import { t } from "@loom/language";
import { useQueryClient } from "@tanstack/react-query";
import { use, type KeyboardEvent } from "react";
import { movePageTo } from "../pages/pages-query.ts";
import { inView, partWithFocus } from "./at-view.ts";
import { setValues } from "./database-query.ts";
import { OnlyToRead } from "./only-to-read.ts";
import { useFocusAfter, type DragOrder } from "./use-drag-order.tsx";

/** What a row holds at its new place, besides what it does. A refusal names the one it is `about`. */
interface Held {
  values: Record<string, StoredValue | null>;
  about: Property;
}

/** Where a row goes: beside another one, to where it holds something else, or both in one act. */
export type RowPlace =
  | { to: BesidePage; holds?: undefined }
  | { to?: BesidePage | undefined; holds: Held };

/** Keeps a row in sight at its new place. Answers with the way back, for when that is refused. */
export type KeepInSight = (id: string, place: RowPlace) => () => void;

/** What every layout has whose rows are put in order by hand. */
export interface RowMoves extends Pick<DragOrder, "isDragged" | "source" | "lineAt"> {
  /** How deep the row would stand that is dropped at the line this one has. */
  depthAt: (id: string) => number;
  /** Why a row can't go one up or down, or null. */
  withheld: (id: string, by: 1 | -1) => string | null;
  step: (id: string, by: 1 | -1) => void;
  /** For what a row stands in. */
  onKeyDown: (id: string) => (event: KeyboardEvent) => void;
}

const arrows = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"] as const;
export type Arrow = (typeof arrows)[number];

export interface MovingRows {
  move: (row: Page, place: RowPlace) => void;
  /**
   * Call it before a change by a key or a menu: what of the row has the focus has it there
   * too. `part` says which, where that isn't what has it now, and `orElse` what gets it
   * where the row doesn't show.
   */
  focusGoesAlong: (
    id: string,
    other?: { part?: string | undefined; orElse?: () => HTMLElement | null },
  ) => void;
  /** Alt and an arrow: does what `way` answers, which with undefined leaves the key alone. */
  onArrow: (event: KeyboardEvent, way: (arrow: Arrow) => (() => void) | undefined) => void;
}

export function useMovingRows({
  keep,
  drawn,
}: {
  keep: KeepInSight;
  /** Changes with every place a row can go to, as the ids in their order do. */
  drawn: readonly string[];
}): MovingRows {
  const queryClient = useQueryClient();
  const onlyToRead = use(OnlyToRead);
  const focusAfter = useFocusAfter(drawn);
  const write = (row: Page, { to, holds }: RowPlace) => {
    if (!holds) return movePageTo(queryClient, row.id, to);
    const { values, about } = holds;
    const value = values[about.id] ?? null;
    return setValues(queryClient, row, values, { property: about, value, to });
  };
  return {
    move: (row, place) => {
      const takeBack = keep(row.id, place);
      void write(row, place).then((isDone) => isDone || takeBack());
    },
    focusGoesAlong: (id, { part = partWithFocus(), orElse } = {}) => {
      const { activeElement } = document;
      focusAfter(() => {
        const row = inView(`[data-row="${id}"]`);
        if (row?.contains(activeElement)) return activeElement as HTMLElement;
        return row?.querySelector<HTMLElement>(part) ?? orElse?.();
      });
    },
    onArrow: (event, way) => {
      // In a field the keys are the field's.
      if (onlyToRead || !event.altKey || event.target instanceof HTMLInputElement) return;
      const arrow = arrows.find((each) => each === event.key);
      const goes = arrow && way(arrow);
      if (!goes) return;
      event.preventDefault();
      goes();
    },
  };
}

/** One up or down among the rows that one stands beside, and why it can't. */
export function upAndDown({
  isSorted,
  besideOf,
  onLevel,
  hasMore,
  go,
}: {
  isSorted: boolean;
  /** Those a row can change places with, itself among them. */
  besideOf: (id: string) => readonly string[];
  /** They are those under the same row, in a View that shows sub-items. */
  onLevel: boolean;
  /** Whether more come after them that don't show. */
  hasMore: (id: string) => boolean;
  go: (id: string, to: BesidePage) => void;
}): Pick<RowMoves, "withheld" | "step"> {
  const stepTo = (id: string, by: 1 | -1): BesidePage | undefined => {
    const ids = besideOf(id);
    const beside = ids.includes(id) ? ids[ids.indexOf(id) + by] : undefined;
    return beside === undefined ? undefined : { beside, edge: by === 1 ? "after" : "before" };
  };
  return {
    withheld: (id, by) => {
      if (isSorted) return t("databases.view.sorted");
      if (stepTo(id, by)) return null;
      if (onLevel) return t(`databases.view.${by === -1 ? "firstOnLevel" : "lastOnLevel"}`);
      if (by === -1) return t("databases.view.first");
      return t(`databases.view.${hasMore(id) ? "lastShown" : "last"}`);
    },
    step: (id, by) => {
      const to = isSorted ? undefined : stepTo(id, by);
      if (to) go(id, to);
    },
  };
}
