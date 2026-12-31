// Dragging things to another place, the same for everything in Loom that has an order: what
// is dragged says where it would go while it is over something that takes it, and once that
// is so, it and all that made room for it glide there. Things in one order make room while it
// is still held (room.ts). Nothing is dragged on a touch screen:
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
import { hold, together } from "./hold.ts";
import { canMakeRoom, closeRoom, makeRoom, resting, type Drawn } from "./room.ts";

export interface Dragging<Aim> {
  isDragged: (id: string) => boolean;
  /** Where a drop now would go. */
  aim: Aim | undefined;
  /** The others make room for what is dragged, so that no line has to say where it goes. */
  makesRoom: boolean;
  /** For what is taken hold of. */
  source: (id: string) => {
    /** Marks it, unless nothing can be dragged. */
    "data-drag-source"?: string;
    onPointerDown?: (event: PointerEvent<HTMLElement>) => void;
  };
  /**
   * For what takes it. `aimAt` answers with undefined where a drop would do nothing. Of
   * several that stand in each other the innermost that has an answer takes it: null says
   * that it is at its own place there. `aim` is what the last answer was.
   */
  target: (
    aimAt: (
      id: string,
      event: PointerEvent<HTMLElement>,
      aim: Aim | undefined,
    ) => Aim | null | undefined,
  ) => {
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
  /** Where they stood by themselves, whatever they had made room for. */
  rests: ReadonlyMap<string, DOMRect>;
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

/** So far beside them the pointer may slip. */
const slack = 24;

/** Whether the pointer is somewhere among them. */
function isWithin(lines: readonly Drawn[], { x, y }: Point): boolean {
  const boxes = lines.map(([first]) => resting(first!));
  return (
    x >= Math.min(...boxes.map(({ left }) => left)) - slack &&
    x <= Math.max(...boxes.map(({ right }) => right)) + slack &&
    y >= Math.min(...boxes.map(({ top }) => top)) - slack &&
    y <= Math.max(...boxes.map(({ bottom }) => bottom)) + slack
  );
}

/** What stands in an order that a drag changes. */
export interface InOrder<Aim> {
  /** All that have a place, as they stand now. */
  ids: readonly string[];
  /** The same as they would stand after this drop. */
  after: (id: string, aim: Aim) => readonly string[];
}

export function useDragging<Aim>({
  drop,
  withheld = false,
  drawn,
  inOrder,
}: {
  drop: (id: string, aim: Aim) => void;
  /** Nothing can be dragged. */
  withheld?: boolean;
  /** What else glides with something, besides the element it is marked by. */
  drawn?: (id: string) => readonly (Element | undefined)[];
  /** With it the others make room while something is dragged. */
  inOrder?: InOrder<Aim>;
}): Dragging<Aim> {
  const scope = useId();
  const [drag, setDrag] = useState<{
    id: string;
    aim?: Aim | undefined;
    makesRoom: boolean;
  } | null>(null);
  /** The same, for what isn't drawn anew in between. */
  const now = useRef<{
    id: string;
    aim: Aim | undefined;
    isHeard: boolean;
    makesRoom: boolean;
  } | null>(null);
  const before = useRef<Before | null>(null);
  const letGo = useRef<(() => void) | null>(null);
  const lifted = useRef<HTMLElement | null>(null);
  const latest = useRef({ drop, drawn, inOrder });
  useLayoutEffect(() => {
    latest.current = { drop, drawn, inOrder };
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

  /** Those that stand in an order, in it; null unless each of them is drawn once. */
  const inLine = useCallback(() => {
    const { inOrder: them, drawn: more } = latest.current;
    if (!them) return null;
    const lines = them.ids.map((id) => {
      const found = document.querySelectorAll(`[data-place="${CSS.escape(`${scope} ${id}`)}"]`);
      if (found.length !== 1) return [];
      return [found[0]!, ...(more?.(id) ?? []).filter((each) => each !== undefined)];
    });
    return canMakeRoom(lines) ? lines : null;
  }, [scope]);
  /** The others make room for it where it would go now. */
  const showRoom = useCallback(() => {
    const { inOrder: them } = latest.current;
    const held = now.current;
    const lines = held?.makesRoom ? inLine() : null;
    if (!held || !them || !lines) return;
    const order = held.aim === undefined ? them.ids : them.after(held.id, held.aim);
    const places = order.map((id) => them.ids.indexOf(id));
    makeRoom(lines, places, them.ids.indexOf(held.id));
  }, [inLine]);
  // What is in the list may change under what is dragged.
  const listed = inOrder?.ids.join(" ");
  useLayoutEffect(showRoom, [listed, showRoom]);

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
      const rests = new Map(elements.map(([key, element]) => [key, resting(element)] as const));
      const dragged = copy ? elements.find(([, each]) => each === lifted.current)?.[0] : undefined;
      const over = setTimeout(() => {
        before.current = null;
        copy?.putBack();
        closeRoom(inLine() ?? []);
        setDrag(null);
      }, soon);
      before.current = { boxes, rests, dragged, copy, over };
    },
    [all, inLine],
  );

  // Once the change is drawn, whichever drawing that is.
  useLayoutEffect(() => {
    if (!before.current) return;
    const { boxes, rests, dragged, copy, over } = before.current;
    const elements = all();
    const moves = [...elements].flatMap(([key, element]) => {
      const [was, stood, is] = [boxes.get(key), rests.get(key), resting(element)];
      const isElsewhere = !stood || Math.hypot(stood.left - is.left, stood.top - is.top) >= 1;
      return isElsewhere ? [{ key, element, was, is }] : [];
    });
    const isGone = [...boxes.keys()].some((key) => !elements.has(key));
    if (moves.length === 0 && !isGone) return;
    // Something else may change first, such as a row that unfolds to take it.
    const itself = [...elements.keys()].filter((key) => dragged && idIn(key) === idIn(dragged));
    if (itself.length > 0 && !moves.some(({ key }) => itself.includes(key))) return;
    for (const element of elements.values()) settled(element);
    before.current = null;
    clearTimeout(over);
    const from = copy?.corner();
    copy?.drop();
    if (copy) setDrag(null);
    for (const { key, element, was, is } of moves) {
      if (copy && from && key === dragged) {
        const came = { x: from.x - is.left, y: from.y - is.top };
        glide(element, came, { opacity: copy.opacity, zIndex: 30 });
      } else if (was && (isInSight(was) || isInSight(is))) {
        glide(element, { x: was.left - is.left, y: was.top - is.top });
      }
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
    makesRoom: drag?.makesRoom ?? false,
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
                setDrag({ id, aim, makesRoom: now.current.makesRoom });
                showRoom();
              };
              const pressed = hold(nativeEvent, {
                lifted: () => {
                  lifted.current = held ?? currentTarget;
                  return { ...together(lifted.current), leavesGap: inLine() !== null };
                },
                started: () => {
                  const makesRoom = inLine() !== null;
                  now.current = { id, aim: undefined, isHeard: false, makesRoom };
                  // What is under the pointer hears of this very move next.
                  flushSync(() => setDrag({ id, makesRoom }));
                  showRoom();
                },
                isTaken: () => now.current?.isHeard ?? false,
                moved: (pointer) => {
                  if (!now.current) return;
                  // Between two of them, it stays where they have made room.
                  const isAmong = now.current.makesRoom && isWithin(inLine() ?? [], pointer);
                  if (!now.current.isHeard && !isAmong) aimed(undefined);
                  now.current.isHeard = false;
                },
                cancelled: () => {
                  if (now.current?.makesRoom) closeRoom(inLine() ?? []);
                  now.current = null;
                  setDrag(null);
                },
                dropped: (copy) => {
                  const { aim, makesRoom = false } = now.current ?? {};
                  now.current = null;
                  if (aim === undefined) {
                    copy.putBack();
                    if (makesRoom) closeRoom(inLine() ?? []);
                    return setDrag(null);
                  }
                  // It stays faint until it is where it goes.
                  setDrag({ id, makesRoom });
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
        const answer = aimAt(held.id, event, held.aim);
        if (answer === undefined) return;
        const aim = answer ?? undefined;
        held.isHeard = true;
        if (JSON.stringify(held.aim) === JSON.stringify(aim)) return;
        held.aim = aim;
        setDrag({ id: held.id, aim, makesRoom: held.makesRoom });
        showRoom();
      },
    }),
  };
}
