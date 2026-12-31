// Putting the things of a list in order by dragging them, the same for a Database's
// Views, its columns, its rows and the list of its Properties. What is dragged goes in
// front of another one or last, and the others make room for it before it is dropped. Where
// that can't be shown, as they go on in a next line in several sizes, a line says where
// (dragging/use-dragging.ts).

import { cn } from "@loom/ui/lib/class-names";
import { use, useLayoutEffect, useRef } from "react";
import { useDragging, type Dragging } from "../dragging/use-dragging.ts";
import { OnlyToRead } from "./only-to-read.ts";

export interface DragOrder extends Pick<Dragging<Aim>, "isDragged" | "source" | "glides"> {
  /** Which edge of this one the dragged one would go to, for a line there. */
  lineAt: (id: string) => Edge | null;
  /** For what it is dropped on, which glides when the order changes. */
  target: (id: string) => ReturnType<Dragging<Aim>["target"]> & ReturnType<Dragging<Aim>["place"]>;
}
export type Edge = "start" | "end";
/** In front of which one it would go, or with null last. */
interface Aim {
  before: string | null;
}

export function useDragOrder({
  ids,
  across = false,
  withheld = false,
  stays,
  within,
  place,
  drawn,
}: {
  /** In the order they show. */
  ids: readonly string[];
  /** They stand side by side, not one under the other. */
  across?: boolean;
  withheld?: boolean;
  /** Whether a drop there would do nothing, where that isn't for the order alone to say. */
  stays?: ((id: string, before: string | null) => boolean) | undefined;
  /**
   * Whether one stands under the other and goes with it. Then a line says too how deep a drop
   * would stand.
   */
  within?: ((id: string, over: string) => boolean) | undefined;
  /** Puts one in front of another, or with null last. */
  place: (id: string, before: string | null) => void;
  /** What else of each glides, besides what it is dropped on. */
  drawn?: (id: string) => readonly (Element | undefined)[];
}): DragOrder {
  const onlyToRead = use(OnlyToRead);
  const after = (id: string) => ids[ids.indexOf(id) + 1] ?? null;
  const { aim, isDragged, makesRoom, source, target, glides, ...dragging } = useDragging<Aim>({
    withheld: onlyToRead || withheld,
    drop: (id, { before }) => place(id, before),
    inOrder: {
      ids,
      after: (id, { before }) => {
        const goes = ids.filter((each) => each === id || within?.(each, id));
        const others = ids.filter((each) => !goes.includes(each));
        const at = before === null ? -1 : others.indexOf(before);
        return others.toSpliced(at === -1 ? others.length : at, 0, ...goes);
      },
    },
    ...(drawn && { drawn }),
  });
  return {
    isDragged,
    source,
    glides,
    lineAt: (id) => {
      if (!aim || (makesRoom && !within)) return null;
      if (aim.before === id) return "start";
      return aim.before === null && ids.at(-1) === id ? "end" : null;
    },
    target: (id) => ({
      ...dragging.place(id),
      ...target((dragged, { currentTarget, clientX, clientY }, now) => {
        // Over the gap that they made for it, that stays where it is.
        if (makesRoom && (dragged === id || within?.(id, dragged))) return now ?? null;
        const { left, top, width, height } = currentTarget.getBoundingClientRect();
        const isFirstHalf = across ? clientX < left + width / 2 : clientY < top + height / 2;
        const before = isFirstHalf ? id : after(id);
        const isThere = stays?.(dragged, before) ?? [dragged, after(dragged)].includes(before);
        return isThere ? null : { before };
      }),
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
      data-slot="landing"
      className={cn(
        "pointer-events-none absolute z-20 rounded-full bg-landing",
        across ? "inset-y-1 w-1" : "inset-x-1 h-1",
        across && (edge === "start" ? "-left-0.75" : "-right-0.75"),
        !across && (edge === "start" ? "-top-0.5" : "-bottom-0.5"),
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
