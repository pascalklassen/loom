// Putting the things of a list in order by dragging them, the same for a Database's
// Views, its columns, its rows and the list of its Properties. What is dragged goes in
// front of another one or last, and a line shows where before it is dropped. Nothing
// is dragged on a touch screen: menus and keys do the same there.

import { cn } from "@loom/ui/lib/class-names";
import { touchSized } from "@loom/ui/lib/touch";
import { use, useLayoutEffect, useRef, useState, type DragEvent } from "react";
import { OnlyToRead } from "./only-to-read.ts";

export interface DragOrder {
  isDragged: (id: string) => boolean;
  /** Which edge of this one the dragged one would go to, for a line there. */
  lineAt: (id: string) => Edge | null;
  /** For what is taken hold of. */
  source: (id: string) => {
    draggable: boolean;
    onDragStart: (event: DragEvent<HTMLElement>) => void;
    onDragEnd: () => void;
  };
  /** For what it is dropped on. */
  target: (id: string) => {
    onDragOver: (event: DragEvent<HTMLElement>) => void;
    onDragLeave: (event: DragEvent<HTMLElement>) => void;
    onDrop: (event: DragEvent<HTMLElement>) => void;
  };
}
export type Edge = "start" | "end";

export function useDragOrder({
  ids,
  across = false,
  withheld = false,
  stays,
  place,
}: {
  /** In the order they show. */
  ids: readonly string[];
  /** They stand side by side, not one under the other. */
  across?: boolean;
  withheld?: boolean;
  /** Whether a drop there would do nothing, where that isn't for the order alone to say. */
  stays?: ((id: string, before: string | null) => boolean) | undefined;
  /** Puts one in front of another, or with null last. */
  place: (id: string, before: string | null) => void;
}): DragOrder {
  /** What is dragged, and in front of which it would go now. */
  const [drag, setDrag] = useState<{ id: string; before?: string | null } | null>(null);
  const draggable = !use(OnlyToRead) && !withheld && !touchSized();
  const after = (id: string) => ids[ids.indexOf(id) + 1] ?? null;
  const aim = (before: string | null | undefined) =>
    setDrag((now) => (now && now.before !== before ? { id: now.id, before } : now) as typeof drag);
  return {
    isDragged: (id) => drag?.id === id,
    lineAt: (id) => {
      if (drag?.before === undefined) return null;
      if (drag.before === id) return "start";
      return drag.before === null && ids.at(-1) === id ? "end" : null;
    },
    source: (id) => ({
      draggable,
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
    target: (id) => ({
      onDragOver: (event) => {
        // Of this list: what comes from elsewhere is none of its things.
        if (!drag) return;
        const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
        const isFirstHalf = across
          ? event.clientX < left + width / 2
          : event.clientY < top + height / 2;
        const before = isFirstHalf ? id : after(id);
        // It says nothing where a drop would do nothing.
        const isThere = stays?.(drag.id, before) ?? [drag.id, after(drag.id)].includes(before);
        if (isThere) return aim(undefined);
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        aim(before);
      },
      onDragLeave: (event) => {
        const to = event.relatedTarget;
        if (!(to instanceof Node && event.currentTarget.contains(to))) aim(undefined);
      },
      onDrop: (event) => {
        if (drag?.before === undefined) return;
        event.preventDefault();
        place(drag.id, drag.before);
        setDrag(null);
      },
    }),
  };
}

/** The same list with one of it in front of another, or with null last. */
export function inFrontOf(ids: readonly string[], id: string, before: string | null): string[] {
  const others = ids.filter((each) => each !== id);
  return others.toSpliced(before === null ? others.length : others.indexOf(before), 0, id);
}

/** In front of which one it goes, one step on or back; undefined at the end of the list. */
export function stepped(ids: readonly string[], id: string, by: 1 | -1): string | null | undefined {
  const at = ids.indexOf(id);
  if (at === -1 || ids[at + by] === undefined) return undefined;
  return ids[by === 1 ? at + 2 : at - 1] ?? null;
}

/** Where a drop would land: a line at an edge of what it stands in. */
export function DropLine({
  edge,
  across = false,
  start = 0,
}: {
  edge: Edge | null;
  across?: boolean;
  /** How far in it starts, in rem: under another row, where rows have sub-items. */
  start?: number;
}) {
  if (!edge) return null;
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute z-20 rounded-full bg-strong",
        across ? "inset-y-1 w-0.5" : "inset-x-1 h-0.5",
        across && (edge === "start" ? "-left-0.5" : "-right-0.5"),
        !across && (edge === "start" ? "-top-px" : "-bottom-px"),
      )}
      style={start > 0 ? { left: `${start + 0.25}rem` } : undefined}
    />
  );
}

/**
 * Gives something the focus once the list it stands in is drawn in another order:
 * moving it there takes the focus away. `order` is the ids of the list.
 */
export function useFocusAfter(
  order: readonly string[],
): (find: () => HTMLElement | null | undefined) => void {
  const next = useRef<(() => HTMLElement | null | undefined) | null>(null);
  const drawn = order.join(" ");
  useLayoutEffect(() => {
    const find = next.current;
    next.current = null;
    find?.()?.focus();
  }, [drawn]);
  return (find) => {
    next.current = find;
  };
}
