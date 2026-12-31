// Dragging things to another place, the same for everything in Loom that has an order: what
// is dragged says where it would go while it is over something that takes it, and once that
// is so, it and all that made room for it glide there. Nothing is dragged on a touch screen:
// menus and keys do the same there.

import { glide, settled, type Lifted, type Point } from "@loom/ui/lib/motion";
import { touchSized } from "@loom/ui/lib/touch";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import { flushSync } from "react-dom";
import { hold } from "./hold.ts";

export interface Dragging<Aim> {
  isDragged: (id: string) => boolean;
  /** Where a drop now would go. */
  aim: Aim | undefined;
  /** For what is taken hold of. */
  source: (id: string) => {
    /** Marks it, unless nothing can be dragged. */
    "data-drag-source"?: string;
    onPointerDown?: (event: PointerEvent<HTMLElement>) => void;
  };
  /**
   * For what takes it. `aimAt` answers with undefined where a drop would do nothing. Of
   * several that stand in each other the innermost that has an answer takes it.
   */
  target: (aimAt: (id: string, event: PointerEvent<HTMLElement>) => Aim | undefined) => {
    onPointerMove: (event: PointerEvent<HTMLElement>) => void;
  };
  /** For what glides when the order changes, and is what follows the pointer. */
  place: (id: string) => { "data-place": string };
  /** Call it before a change by a key or a menu: what that moves glides too. */
  glides: () => void;
}

/** Where things were before the change that is on its way. */
interface Before {
  boxes: ReadonlyMap<string, DOMRect>;
  /** What of them the copy is of. */
  dragged: string | undefined;
  copy: Lifted | null;
  over: ReturnType<typeof setTimeout>;
}

/** A change that hasn't come by then won't. */
const soon = 500;

/** Of `nth index id`. */
const idIn = (key: string) => key.split(" ").slice(2).join(" ");

const isInSight = ({ top, bottom, left, right }: DOMRect) =>
  bottom > 0 && right > 0 && top < innerHeight && left < innerWidth;

export function useDragging<Aim>({
  drop,
  withheld = false,
  drawn,
}: {
  drop: (id: string, aim: Aim) => void;
  /** Nothing can be dragged. */
  withheld?: boolean;
  /** What else glides with something, besides the element it is marked by. */
  drawn?: (id: string) => readonly (Element | undefined)[];
}): Dragging<Aim> {
  const scope = useId();
  const [drag, setDrag] = useState<{ id: string; aim?: Aim | undefined } | null>(null);
  /** The same, for what isn't drawn anew in between. */
  const now = useRef<{ id: string; aim: Aim | undefined; isHeard: boolean } | null>(null);
  const before = useRef<Before | null>(null);
  const letGo = useRef<(() => void) | null>(null);
  const lifted = useRef<HTMLElement | null>(null);
  const latest = useRef({ drop, drawn });
  useLayoutEffect(() => {
    latest.current = { drop, drawn };
  });

  /** Everything that glides, by its id and which of its elements it is: a row can be drawn twice. */
  const all = useCallback(() => {
    const elements = new Map<string, Element>();
    const seen = new Map<string, number>();
    const marked = `[data-place^="${CSS.escape(scope)} "]`;
    for (const element of document.querySelectorAll<HTMLElement>(marked)) {
      const id = element.dataset["place"]!.slice(scope.length + 1);
      const nth = seen.get(id) ?? 0;
      seen.set(id, nth + 1);
      const parts = [element, ...(latest.current.drawn?.(id) ?? [])];
      for (const [index, part] of parts.entries()) {
        if (part) elements.set(`${nth} ${index} ${id}`, part);
      }
    }
    return elements;
  }, [scope]);

  const measure = useCallback(
    (copy: Lifted | null) => {
      if (before.current) {
        clearTimeout(before.current.over);
        before.current.copy?.drop();
      }
      const elements = [...all()];
      const boxes = new Map(
        elements.map(([key, element]) => [key, element.getBoundingClientRect()] as const),
      );
      const dragged = copy ? elements.find(([, each]) => each === lifted.current)?.[0] : undefined;
      const over = setTimeout(() => {
        before.current = null;
        copy?.putBack();
        setDrag(null);
      }, soon);
      before.current = { boxes, dragged, copy, over };
    },
    [all],
  );

  // Once the change is drawn, whichever drawing that is.
  useLayoutEffect(() => {
    if (!before.current) return;
    const { boxes, dragged, copy, over } = before.current;
    const elements = all();
    for (const element of elements.values()) settled(element);
    const moves = [...elements].flatMap(([key, element]) => {
      const was = boxes.get(key);
      const is = element.getBoundingClientRect();
      const by: Point = was ? { x: was.left - is.left, y: was.top - is.top } : { x: 0, y: 0 };
      return !was || Math.hypot(by.x, by.y) >= 1 ? [{ key, element, was, is, by }] : [];
    });
    const isGone = [...boxes.keys()].some((key) => !elements.has(key));
    if (moves.length === 0 && !isGone) return;
    // Something else may change first, such as a row that unfolds to take it.
    const itself = [...elements.keys()].filter((key) => dragged && idIn(key) === idIn(dragged));
    if (itself.length > 0 && !moves.some(({ key }) => itself.includes(key))) return;
    before.current = null;
    clearTimeout(over);
    const from = copy?.corner();
    copy?.drop();
    if (copy) setDrag(null);
    for (const { key, element, was, is, by } of moves) {
      if (from && key === dragged) {
        const came = { x: from.x - is.left, y: from.y - is.top };
        glide(element, came, { opacity: 0.5, zIndex: 30 });
      } else if (was && (isInSight(was) || isInSight(is))) glide(element, by);
    }
  });

  useEffect(
    () => () => {
      letGo.current?.();
      clearTimeout(before.current?.over);
      before.current?.copy?.drop();
    },
    [],
  );

  const canHold = !withheld && !touchSized();
  return {
    aim: drag?.aim,
    isDragged: (id) => drag?.id === id,
    place: (id) => ({ "data-place": `${scope} ${id}` }),
    glides: () => measure(null),
    source: (id) =>
      canHold
        ? {
            "data-drag-source": "",
            onPointerDown: ({ currentTarget, nativeEvent }) => {
              const mark = `[data-place="${CSS.escape(scope)} ${CSS.escape(id)}"]`;
              const line =
                currentTarget.closest<HTMLElement>(mark) ??
                document.querySelector<HTMLElement>(mark);
              const held = "place" in currentTarget.dataset ? currentTarget : line;
              const aimed = (aim: Aim | undefined) => {
                if (!now.current || JSON.stringify(now.current.aim) === JSON.stringify(aim)) return;
                now.current.aim = aim;
                setDrag({ id, aim });
              };
              const pressed = hold(nativeEvent, {
                lifted: () => (lifted.current = held ?? currentTarget),
                started: () => {
                  now.current = { id, aim: undefined, isHeard: false };
                  // What is under the pointer hears of this very move next.
                  flushSync(() => setDrag({ id }));
                },
                isTaken: () => now.current?.isHeard ?? false,
                moved: () => {
                  if (!now.current) return;
                  if (!now.current.isHeard) aimed(undefined);
                  now.current.isHeard = false;
                },
                cancelled: () => {
                  now.current = null;
                  setDrag(null);
                },
                dropped: (copy) => {
                  const aim = now.current?.aim;
                  now.current = null;
                  if (aim === undefined) {
                    copy.putBack();
                    return setDrag(null);
                  }
                  // It stays faint until it is where it goes.
                  setDrag({ id });
                  measure(copy);
                  latest.current.drop(id, aim);
                },
              });
              if (pressed) letGo.current = pressed;
            },
          }
        : {},
    target: (aimAt) => ({
      onPointerMove: (event) => {
        const held = now.current;
        if (!held || held.isHeard) return;
        const aim = aimAt(held.id, event);
        if (aim === undefined) return;
        held.isHeard = true;
        if (JSON.stringify(held.aim) === JSON.stringify(aim)) return;
        held.aim = aim;
        setDrag({ id: held.id, aim });
      },
    }),
  };
}
