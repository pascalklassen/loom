// How a card of a board goes elsewhere: dragged into another column, where it takes that
// one's value, or to another place among its cards, which is the one order by hand. Alt
// and an arrow does the same, and so does its "…". A drop is one act, so one Undo takes
// back both what it holds and where it stands.

import { noValueColumn, type BesidePage, type Property } from "@loom/contract";
import { valueInColumn } from "@loom/databases";
import { touchSized } from "@loom/ui/lib/touch";
import { useQueryClient } from "@tanstack/react-query";
import { use, useEffect, useState, type DragEvent, type KeyboardEvent } from "react";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { movePageTo } from "../pages/pages-query.ts";
import type { MenuOfChoices } from "../shell/tree-menu.tsx";
import { inView } from "./at-view.ts";
import { setValue } from "./database-query.ts";
import { OnlyToRead } from "./only-to-read.ts";
import type { ShownColumn } from "./use-board-columns.ts";
import { stepped, useFocusAfter, type DragOrder, type Edge } from "./use-drag-order.tsx";
import type { RowOrder } from "./use-row-order.ts";

const platform = detectPlatform();

/** Marks what stands for a column where its cards don't show: it is given the focus then. */
export const columnMark = (column: string) => ({ "data-board-column": column });

/** Where a dragged card would go: into a column, and there beside another card where that counts. */
interface Aim {
  column: string;
  to?: BesidePage;
}

export interface CardMoves extends Pick<RowOrder, "withheld" | "step" | "onKeyDown"> {
  isDragged: (id: string) => boolean;
  source: DragOrder["source"];
  /** For all that takes a card for a column: the column, folded or not, or its pill. */
  target: (column: ShownColumn) => ReturnType<DragOrder["target"]>;
  /** Whether a drop now would go into this column. */
  isOver: (column: string) => boolean;
  /** At which edge of this card the dragged one would go. */
  lineAt: (id: string) => Edge | null;
  /** The columns a card can go to, for its menu. */
  into: (id: string) => MenuOfChoices;
  /** This card goes to another column: then it has the focus there, or what stands for that. */
  goes: (id: string, column: string) => void;
}

export function useCardMoves({
  by,
  columns,
  isSorted,
  stay,
  letGo,
}: {
  /** Null where the View has no columns, and so no cards to move. */
  by: Property | null;
  columns: readonly ShownColumn[];
  /** Whether the View sorts its rows: then cards go from column to column alone. */
  isSorted: boolean;
  /** The card stays there in sight, until the person is at something else. */
  stay: (id: string, to?: BesidePage) => void;
  letGo: (id: string) => void;
}): CardMoves {
  const queryClient = useQueryClient();
  const onlyToRead = use(OnlyToRead);
  const [drag, setDrag] = useState<{ id: string; aim?: Aim | undefined } | null>(null);
  // A card that goes elsewhere in another window while it is dragged here is drawn anew, and
  // then its drag ends without a word. No pointer moves during a drag, so the next that does
  // tells.
  const isDragging = drag !== null;
  useEffect(() => {
    if (!isDragging) return;
    const over = new AbortController();
    for (const next of ["pointermove", "pointerdown"]) {
      document.addEventListener(next, () => setDrag(null), { capture: true, signal: over.signal });
    }
    return () => over.abort();
  }, [isDragging]);
  const focusAfter = useFocusAfter(
    columns.flatMap(({ id, rows }) => [id, ...rows.map((row) => row.id)]),
  );
  /** None for a row that went meanwhile. */
  const columnOf = (id: string) => columns.find(({ rows }) => rows.some((row) => row.id === id));
  const shownBeside = (id: string) => columnOf(id)?.shown.map((row) => row.id) ?? [];
  /** A Task always has a status, so none is moved to where there is none. */
  const takesCards = (column: string) => by?.type !== "status" || column !== noValueColumn;

  const goes = (id: string, column: string) => {
    const { activeElement } = document;
    const pressed = activeElement?.closest<HTMLElement>("[data-press]")?.dataset["press"];
    const had = pressed
      ? `[data-press="${pressed}"]`
      : activeElement?.matches("[data-row-more], [role^=menuitem]")
        ? "[data-row-more]"
        : "[data-row-title]";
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
    stay(id, to);
    const isInOrder = column === from.id;
    if (isInOrder ? !to : !by) return;
    const isDone = isInOrder
      ? await movePageTo(queryClient, id, to!)
      : await setValue(queryClient, row, by!, valueInColumn(column), to);
    if (!isDone) letGo(id);
  };
  const go = (id: string, column: string) => {
    if (column === columnOf(id)?.id) return;
    goes(id, column);
    void put(id, { column });
  };

  /** Where a drop would go here and now; undefined where it would do nothing. */
  const aimAt = (
    { id }: { id: string },
    column: ShownColumn,
    event: DragEvent,
  ): Aim | undefined => {
    if (!takesCards(column.id)) return undefined;
    const isHere = columnOf(id)?.id === column.id;
    const cards = column.shown.flatMap((row) => {
      const card = event.currentTarget.querySelector(`[data-row="${row.id}"]`);
      return card && row.id !== id ? [{ id: row.id, box: card.getBoundingClientRect() }] : [];
    });
    if (isSorted || cards.length === 0) return isHere ? undefined : { column: column.id };
    const at = cards.findIndex(({ box }) => event.clientY < box.top + box.height / 2);
    // Where it stands already.
    if (
      isHere &&
      (at === -1 ? cards.length : at) === column.shown.findIndex((row) => row.id === id)
    )
      return undefined;
    return {
      column: column.id,
      to:
        at === -1
          ? { beside: cards.at(-1)!.id, edge: "after" }
          : { beside: cards[at]!.id, edge: "before" },
    };
  };
  const aim = (next: Aim | undefined) =>
    setDrag((now) =>
      now && JSON.stringify(now.aim) !== JSON.stringify(next) ? { id: now.id, aim: next } : now,
    );

  const withheld = (id: string, way: 1 | -1) => {
    if (isSorted) return "This View is sorted.";
    if (stepped(shownBeside(id), id, way) !== undefined) return null;
    if (way === -1) return "It is the first one.";
    return columnOf(id)?.hidden.length ? "It is the last one that shows." : "It is the last one.";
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
    void put(id, { column: column.id, to: { beside, edge: way === 1 ? "after" : "before" } });
  };
  const aside = (id: string, way: 1 | -1) => {
    // A folded one takes a card from the menu or by a drag, where it is seen to do so.
    const open = columns.filter((each) => !each.isFolded && takesCards(each.id));
    const next = open[open.findIndex((each) => each === columnOf(id)) + way];
    if (next) go(id, next.id);
  };

  return {
    isDragged: (id) => drag?.id === id,
    isOver: (column) => drag?.aim?.column === column,
    lineAt: (id) => {
      if (drag?.aim?.to?.beside !== id) return null;
      return drag.aim.to.edge === "before" ? "start" : "end";
    },
    source: (id) => ({
      draggable: !onlyToRead && !touchSized(),
      onDragStart: (event) => {
        // Words picked in a field are dragged by themselves.
        if (event.target !== event.currentTarget) return;
        event.stopPropagation();
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("application/x-loom-order", id);
        setDrag({ id });
      },
      onDragEnd: () => setDrag(null),
    }),
    target: (column) => ({
      onDragOver: (event) => {
        // Of this board: what comes from elsewhere is none of its cards.
        if (!drag) return;
        const next = aimAt(drag, column, event);
        aim(next);
        if (!next) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      },
      onDragLeave: (event) => {
        const to = event.relatedTarget;
        if (!(to instanceof Node && event.currentTarget.contains(to))) aim(undefined);
      },
      onDrop: (event) => {
        const now = drag && aimAt(drag, column, event);
        if (!now) return;
        event.preventDefault();
        void put(drag.id, now);
        setDrag(null);
      },
    }),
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
    into: (id) => ({
      label: `Change ${by?.name}`,
      keys: [formatChord("Alt+ArrowLeft", platform), formatChord("Alt+ArrowRight", platform)],
      choices: [
        ...columns.map(({ id: column, name }) => ({ column, name })),
        // It shows only once there is a card in it.
        ...(columns.some((each) => each.id === noValueColumn)
          ? []
          : [{ column: noValueColumn, name: `No ${by?.name}` }]),
      ]
        .filter(({ column }) => takesCards(column))
        .map(({ column, name }) => ({
          label: name,
          picked: columnOf(id)?.id === column,
          run: () => go(id, column),
        })),
    }),
    goes,
  };
}
