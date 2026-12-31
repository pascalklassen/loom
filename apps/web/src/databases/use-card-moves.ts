// How a card of a board, or a row of a table with groups, goes elsewhere: dragged into
// another column or group, where it takes that one's value, or to another place among its
// cards, which is the one order by hand. Alt and an arrow does the same, and so does its
// "…". A drop is one act, so one Undo takes back both what it holds and where it stands.

import type { BesidePage, Page, Property, RowValues, StoredValue } from "@loom/contract";
import { valuePutInto, type NamedGroup } from "@loom/databases";
import { t } from "@loom/language";
import { useQueryClient } from "@tanstack/react-query";
import { use, type KeyboardEvent, type PointerEvent } from "react";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { movePageTo } from "../pages/pages-query.ts";
import type { MenuOfChoices } from "../shell/tree-menu.tsx";
import { inView, partWithFocus } from "./at-view.ts";
import { setValues } from "./database-query.ts";
import { OnlyToRead } from "./only-to-read.ts";
import { stepped, useFocusAfter, type DragOrder, type Edge } from "./use-drag-order.tsx";
import { useRowDrag, type RowDrag } from "./use-row-drag.ts";
import type { RowOrder } from "./use-row-order.ts";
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

export interface CardMoves extends Pick<RowOrder, "withheld" | "step" | "onKeyDown" | "depthAt"> {
  isDragged: (id: string) => boolean;
  source: RowDrag<Aim>["source"];
  /** For all that takes a card for a column: the column, folded or not, or its pill. */
  target: (column: MoveColumn) => ReturnType<RowDrag<Aim>["target"]>;
  /** Whether a drop now would go into this column. */
  isOver: (column: string) => boolean;
  /** At which edge of this card the dragged one would go. */
  lineAt: (id: string) => Edge | null;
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
  stay,
  letGo,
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
  /** The card stays there in sight, until the person is at something else. It holds `value` now. */
  stay: (id: string, to?: BesidePage, value?: StoredValue | null) => void;
  letGo: (id: string) => void;
  /** Where a table or a list shows sub-items, a row goes among those that stand under the same one. */
  sub?: SubItems | null;
}): CardMoves {
  const queryClient = useQueryClient();
  const onlyToRead = use(OnlyToRead);
  const focusAfter = useFocusAfter(
    columns.flatMap(({ id, rows }) => [id, ...rows.map((row) => row.id)]),
  );
  /** None for a row that went meanwhile. */
  const columnOf = (id: string) => columns.find(({ rows }) => rows.some((row) => row.id === id));
  const shownBeside = (id: string) =>
    sub?.siblingsOf(id) ?? columnOf(id)?.shown.map((row) => row.id) ?? [];
  /** What a card holds there; undefined where none can be put, as in the group of a month. */
  const valueIn = (column: string) => into.find(({ id }) => id === column)?.value;
  const takesCards = (column: string) => valueIn(column) !== undefined;

  const goes = (id: string, column: string) => {
    drag.glides();
    const had = partWithFocus();
    focusAfter(() => {
      const card = inView(`[data-row="${id}"]`);
      if (card) return card.querySelector<HTMLElement>(had);
      return inView(`[data-board-column="${column}"]`);
    });
  };
  const put = async (id: string, { column, to }: Aim) => {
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
    stay(id, to, value);
    if (isInOrder ? !to : !by || value === undefined) return;
    const given = {
      ...(by && value !== undefined ? { [by.id]: value } : {}),
      ...(sub && goesUnder !== undefined ? { [sub.by.id]: goesUnder } : {}),
    };
    const about =
      by && value !== undefined
        ? { property: by, value }
        : { property: sub?.by, value: goesUnder ?? null };
    const isDone =
      Object.keys(given).length === 0 || !about.property
        ? await movePageTo(queryClient, id, to!)
        : await setValues(queryClient, row, given, { ...about, property: about.property, to });
    if (!isDone) letGo(id);
  };
  const go = (id: string, column: string) => {
    if (column === columnOf(id)?.id) return;
    goes(id, column);
    void put(id, { column });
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
  const drag = useRowDrag<Aim>((id, aim) => void put(id, aim));

  const withheld = (id: string, way: 1 | -1) => {
    if (isSorted) return t("databases.view.sorted");
    if (stepped(shownBeside(id), id, way) !== undefined) return null;
    if (sub) return t(way === -1 ? "databases.view.firstOnLevel" : "databases.view.lastOnLevel");
    if (way === -1) return t("databases.view.first");
    return columnOf(id)?.hidden.length ? t("databases.view.lastShown") : t("databases.view.last");
  };
  const step = (id: string, way: 1 | -1) => {
    const column = columnOf(id);
    if (!column || withheld(id, way) !== null) return;
    const ids = shownBeside(id);
    const beside = ids[ids.indexOf(id) + way]!;
    const { activeElement } = document;
    const card = inView(`[data-row="${id}"]`);
    focusAfter(() =>
      card?.contains(activeElement)
        ? (activeElement as HTMLElement)
        : card?.querySelector<HTMLElement>("[data-row-more]"),
    );
    drag.glides();
    void put(id, { column: column.id, to: { beside, edge: way === 1 ? "after" : "before" } });
  };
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
    withheld,
    step,
    onKeyDown: (id) => (event: KeyboardEvent) => {
      if (onlyToRead || !event.altKey || event.target instanceof HTMLInputElement) return;
      const { key } = event;
      if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(key)) return;
      event.preventDefault();
      if (key === "ArrowUp" || key === "ArrowDown") step(id, key === "ArrowUp" ? -1 : 1);
      else aside(id, key === "ArrowLeft" ? -1 : 1);
    },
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
