// How a card of a board, or a row of a table with groups, goes elsewhere: dragged into
// another column or group, where it takes that one's value, or to another place among its
// cards, which is the one order by hand. Alt and an arrow does the same, and so does its
// "…". A drop is one act, so one Undo takes back both what it holds and where it stands.

import type { BesidePage, Page, Property, RowValues } from "@loom/contract";
import { valuePutInto, type NamedGroup } from "@loom/databases";
import { t } from "@loom/language";
import type { PointerEvent } from "react";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import type { MenuOfChoices } from "../shell/tree-menu.tsx";
import { inView } from "./at-view.ts";
import { upAndDown, useMovingRows, type KeepInSight, type RowMoves } from "./use-moving-rows.ts";
import { useRowDrag, type RowDrag } from "./use-row-drag.ts";
import type { SubItems } from "./use-sub-items.ts";

const platform = detectPlatform();

/** Marks what stands for a column where its cards don't show: it is given the focus then. */
export const columnMark = (column: string) => ({ "data-board-column": column });

/** A column of a board or a group of a table, with the cards or rows in it. */
export interface MoveColumn extends NamedGroup {
  isFolded: boolean;
  rows: readonly Page[];
  shown: readonly Page[];
  hidden: readonly string[];
}

/** Where a dragged card would go: into a column, and there beside another card where that counts. */
interface Aim {
  column: string;
  to?: BesidePage;
  /** The last of those that show, where it goes under all of them. */
  under?: string;
}

export interface CardMoves extends RowMoves {
  /** For all that takes a card for a column: the column, folded or not, or its pill. */
  target: (column: MoveColumn) => ReturnType<RowDrag<Aim>["target"]>;
  /** Whether a drop now would go into this column. */
  isOver: (column: string) => boolean;
  /** The columns a card can go to, for its menu; undefined where there are none to pick from. */
  into: (id: string) => MenuOfChoices | undefined;
  /** This card goes to another column: then it has the focus there, or what stands for that. */
  goes: (id: string, column: string) => void;
}

export function useCardMoves({
  by,
  columns,
  into,
  valuesOf,
  isSorted,
  keep,
  sub = null,
}: {
  /** Null where the View has no columns, and so no cards to move. */
  by: Property | null;
  columns: readonly MoveColumn[];
  /** All a card can be put into, also those that don't show while they are empty. */
  into: readonly NamedGroup[];
  valuesOf: (rowId: string) => RowValues;
  /** Whether the View sorts its rows: then cards go from column to column alone. */
  isSorted: boolean;
  keep: KeepInSight;
  /** Where a table or a list shows sub-items, a row goes among those that stand under the same one. */
  sub?: SubItems | null;
}): CardMoves {
  const { move, focusGoesAlong, onArrow } = useMovingRows({
    keep,
    drawn: columns.flatMap(({ id, rows }) => [id, ...rows.map((row) => row.id)]),
  });
  /** None for a row that went meanwhile. */
  const columnOf = (id: string) => columns.find(({ rows }) => rows.some((row) => row.id === id));
  const shownBeside = (id: string) =>
    sub?.siblingsOf(id) ?? columnOf(id)?.shown.map((row) => row.id) ?? [];
  /** What a card holds there; undefined where none can be put, as in the group of a month. */
  const valueIn = (column: string) => into.find(({ id }) => id === column)?.value;
  const takesCards = (column: string) => valueIn(column) !== undefined;

  const goes = (id: string, column: string) => {
    drag.glides();
    focusGoesAlong(id, { orElse: () => inView(`[data-board-column="${column}"]`) });
  };
  const put = (id: string, { column, to }: Aim) => {
    const from = columnOf(id);
    const row = from?.rows.find((each) => each.id === id);
    if (!from || !row) return;
    const isInOrder = column === from.id;
    const its = isInOrder ? undefined : valueIn(column);
    const value =
      by && its !== undefined ? valuePutInto(by, valuesOf(id)[by.id] ?? null, its) : its;
    const parent = to && sub && sub.by.id !== by?.id ? sub.valueBeside(id, to.beside) : undefined;
    // Beside rows of another group it stands by itself, though it stays a sub-item.
    const goesUnder = isInOrder || parent !== null ? parent : undefined;
    const under = sub && goesUnder !== undefined ? { [sub.by.id]: goesUnder } : undefined;
    if (by && value !== undefined) {
      move(row, { to, holds: { values: { [by.id]: value, ...under }, about: by } });
    } else if (isInOrder && to) {
      move(row, under ? { to, holds: { values: under, about: sub!.by } } : { to });
    }
  };
  const go = (id: string, column: string) => {
    if (column === columnOf(id)?.id) return;
    goes(id, column);
    put(id, { column });
  };

  /** Where a drop would go here and now; undefined where it would do nothing. */
  const aimAt = (id: string, column: MoveColumn, event: PointerEvent): Aim | undefined => {
    const isHere = columnOf(id)?.id === column.id;
    if (!isHere && !takesCards(column.id)) return undefined;
    const cards = column.shown.flatMap((row) => {
      const card = event.currentTarget.querySelector(`[data-row="${row.id}"]`);
      return card && !(sub?.isWithin(row.id, id) ?? row.id === id)
        ? [{ id: row.id, box: card.getBoundingClientRect() }]
        : [];
    });
    if (isSorted || cards.length === 0) return isHere ? undefined : { column: column.id };
    const at = cards.findIndex(({ box }) => event.clientY < box.top + box.height / 2);
    // Under all of them it stands by itself, beside the last one that does.
    const last = sub
      ? column.shown.findLast((row) => row.id !== id && sub.placeOf(row.id)?.parent === null)?.id
      : cards.at(-1)!.id;
    const beside = at === -1 ? last : cards[at]!.id;
    if (beside === undefined) return undefined;
    // Where it stands already.
    if (
      isHere &&
      sub?.valueBeside(id, beside) === undefined &&
      (at === -1 ? cards.length : at) === column.shown.findIndex((row) => row.id === id)
    )
      return undefined;
    return {
      column: column.id,
      to: { beside, edge: at === -1 ? "after" : "before" },
      ...(at === -1 ? { under: cards.at(-1)!.id } : {}),
    };
  };
  const drag = useRowDrag<Aim>(put);

  const steps = upAndDown({
    isSorted,
    besideOf: shownBeside,
    onLevel: sub !== null,
    hasMore: (id) => (columnOf(id)?.hidden.length ?? 0) > 0,
    go: (id, to) => {
      focusGoesAlong(id);
      drag.glides();
      put(id, { column: columnOf(id)!.id, to });
    },
  });
  const aside = (id: string, way: 1 | -1) => {
    // A folded one takes a card from the menu or by a drag, where it is seen to do so.
    const open = columns.filter((each) => !each.isFolded && takesCards(each.id));
    const next = open[open.findIndex((each) => each === columnOf(id)) + way];
    if (next) go(id, next.id);
  };

  return {
    isDragged: drag.isDragged,
    // Under all of them it stands by itself.
    depthAt: (id) => (drag.aim?.under === undefined && sub?.placeOf(id)?.depth) || 0,
    isOver: (column) => drag.aim?.column === column,
    lineAt: (id) => {
      if (!drag.aim?.to || (drag.aim.under ?? drag.aim.to.beside) !== id) return null;
      return drag.aim.to.edge === "before" ? "start" : "end";
    },
    source: drag.source,
    target: (column) => drag.target((id, event) => aimAt(id, column, event)),
    ...steps,
    onKeyDown: (id) => (event) =>
      onArrow(
        event,
        (arrow) =>
          ({
            ArrowUp: () => steps.step(id, -1),
            ArrowDown: () => steps.step(id, 1),
            ArrowLeft: () => aside(id, -1),
            ArrowRight: () => aside(id, 1),
          })[arrow],
      ),
    into: (id) => {
      if (into.length === 0) return undefined;
      return {
        label: t("databases.view.change", { property: by?.name ?? "" }),
        keys: [formatChord("Alt+ArrowLeft", platform), formatChord("Alt+ArrowRight", platform)],
        choices: into.map(({ id: column, name }) => ({
          label: name,
          picked: columnOf(id)?.id === column,
          run: () => go(id, column),
        })),
      };
    },
    goes,
  };
}
