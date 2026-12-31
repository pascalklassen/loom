// A press on something that can be put elsewhere, from the pointer going down until it is
// let go. A press that hardly moves stays a click. Else a faint copy of what is held follows
// the pointer, what it is near the edge of scrolls on, and Escape puts everything back.
//
// These are pointer events, not the browser's own dragging: that one shows a picture which
// can't glide anywhere, and says nothing of a drag that ends where nothing takes it.

import { lift, type Lifted, type Point } from "@loom/ui/lib/motion";

/** How far a press may stray and still be a click. */
const click = 5;
/** How close to the edge of what scrolls it scrolls on, and how much each frame. */
const edge = 48;
const step = 8;
/** So far beside what is held the pointer still means what is level with it: the dots stand there. */
const aside = 64;

/** One pointer holds one thing. */
let isHolding = false;

/** What is lifted as one, where it isn't a single element in the look of what it stands in. */
export interface HeldTogether {
  elements: readonly HTMLElement[];
  within: HTMLElement;
  className?: string;
  /** The others make room for it, and it leaves a gap where it was. */
  leavesGap?: boolean;
}

export interface HoldActs {
  /** What follows the pointer. */
  lifted: () => HTMLElement | HeldTogether;
  /** It is dragged from now on, no click any more. */
  started: () => void;
  /** Whether something under the pointer would take it, as far as it has heard by now. */
  isTaken: () => boolean;
  /** The pointer moved, or what is under it did; everything under it has heard of that. */
  moved: (pointer: Point) => void;
  /** It was let go. The copy is there until it is dropped or put back. */
  dropped: (copy: Lifted) => void;
  cancelled: () => void;
}

/** Whether words are picked or typed there, so that a press is none on what it stands in. */
const isField = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.closest("input, textarea, select") !== null);

/** What `element` stands in that can be scrolled, from the inside out. */
function scrollersAround(element: Element): Element[] {
  const all: Element[] = [];
  for (let each = element.parentElement; each; each = each.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(each);
    if (/auto|scroll/.test(overflowX + overflowY)) all.push(each);
  }
  return all;
}

/** Only the way it is dragged, so that what is taken near an edge stays there at first. */
function scrolledBy(at: number, from: number, first: number, last: number): number {
  if (at < first + edge && at < from - click) return -step;
  return at > last - edge && at > from + click ? step : 0;
}

/** Lists and tables can hold nothing but their own. */
const isOfItsOwn = "ul, ol, table, thead, tbody, tfoot, tr";

/** A single one, in what it stands in. */
export function together(element: HTMLElement): HeldTogether {
  let within = element.parentElement!;
  while (within.matches(isOfItsOwn)) within = within.parentElement!;
  return { elements: [element], within };
}

/**
 * Follows a press. It gives what lets go of it, or null where nothing can be taken hold of:
 * by a finger, which scrolls, or in a field.
 */
export function hold(
  press: Pick<PointerEvent, "button" | "clientX" | "clientY" | "pointerId" | "pointerType"> & {
    target: EventTarget | null;
  },
  acts: HoldActs,
): (() => void) | null {
  if (isHolding || press.button !== 0 || press.pointerType === "touch") return null;
  if (isField(press.target)) return null;
  isHolding = true;

  const { pointerId } = press;
  const start: Point = { x: press.clientX, y: press.clientY };
  const root = document.documentElement;
  const over = new AbortController();
  let now = start;
  let copy: Lifted | null = null;
  let scrollers: Element[] = [];
  let next = 0;
  /** From where to where it is held, across. */
  let across = { left: 0, right: 0 };
  let isTelling = false;

  const end = () => {
    isHolding = false;
    over.abort();
    cancelAnimationFrame(next);
    delete root.dataset["dragging"];
  };
  const cancel = () => {
    end();
    copy?.putBack();
    if (copy) acts.cancelled();
  };

  /** Tells what is at this place that the pointer is over it. */
  const tell = ({ x, y }: Point) => {
    isTelling = true;
    const init = { bubbles: true, clientX: x, clientY: y, pointerId, buttons: 1 };
    document.elementFromPoint(x, y)?.dispatchEvent(new PointerEvent("pointermove", init));
    isTelling = false;
  };
  const told = () => {
    const { left, right } = across;
    if (!acts.isTaken() && now.x > left - aside && now.x < right + aside) {
      const x = Math.min(Math.max(now.x, left + 1), right - 1);
      if (x !== now.x) tell({ x, y: now.y });
    }
    acts.moved(now);
  };
  const scroll = () => {
    next = requestAnimationFrame(scroll);
    for (const each of scrollers) {
      const { left, right, top, bottom } = each.getBoundingClientRect();
      const { scrollLeft, scrollTop } = each;
      const isAcross = each.scrollWidth > each.clientWidth;
      const isDown = each.scrollHeight > each.clientHeight;
      if (isAcross) each.scrollLeft += scrolledBy(now.x, start.x, left, right);
      if (isDown) each.scrollTop += scrolledBy(now.y, start.y, top, bottom);
      if (each.scrollLeft !== scrollLeft || each.scrollTop !== scrollTop) return;
    }
  };

  const on = <Type extends keyof WindowEventMap>(
    type: Type,
    heard: (event: WindowEventMap[Type]) => void,
    capture = true,
  ) => window.addEventListener(type, heard, { capture, signal: over.signal });

  // Before anything else hears it, so that all of it knows what is dragged.
  on("pointermove", (event) => {
    if (event.pointerId !== pointerId || isTelling) return;
    now = { x: event.clientX, y: event.clientY };
    if (!copy) {
      if (Math.hypot(now.x - start.x, now.y - start.y) < click) return;
      const held = acts.lifted();
      const { elements, ...look } = held instanceof HTMLElement ? together(held) : held;
      scrollers = scrollersAround(elements[0]!);
      across = elements[0]!.getBoundingClientRect();
      copy = lift(elements, { ...look, pointer: start });
      root.dataset["dragging"] = "";
      acts.started();
      next = requestAnimationFrame(scroll);
    }
    copy.follow(now);
  });
  on(
    "pointermove",
    (event) => {
      if (copy && event.pointerId === pointerId && !isTelling) told();
    },
    false,
  );
  // The pointer may rest while the page moves under it.
  on("scroll", () => {
    if (!copy) return;
    tell(now);
    told();
  });
  on("pointerup", (event) => {
    if (event.pointerId !== pointerId) return;
    end();
    if (!copy) return;
    // The click that follows is none on what it is dropped on.
    const noClick = new AbortController();
    window.addEventListener(
      "click",
      (clicked) => {
        clicked.preventDefault();
        clicked.stopPropagation();
      },
      { capture: true, signal: noClick.signal },
    );
    setTimeout(() => noClick.abort());
    acts.dropped(copy);
  });
  on("pointercancel", (event) => event.pointerId === pointerId && cancel());
  on("blur", (event) => event.target === window && cancel());
  on("keydown", (event) => {
    if (!copy || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    cancel();
  });
  // Neither a link nor picked words are dragged along.
  for (const own of ["dragstart", "selectstart"] as const) {
    document.addEventListener(own, (event) => event.preventDefault(), {
      capture: true,
      signal: over.signal,
    });
  }
  return cancel;
}
