// How things move. When an order changes, what is dragged follows the pointer as a faint
// copy, and once it is let go everything glides from where it was to where it is. What comes
// fades in, and what goes leaves a copy that fades out: the page itself is as it will be from
// the first moment, so neither the focus nor the next press waits for any of it. For
// someone who asked their system for less motion, all of it is there at once.

export interface Point {
  x: number;
  y: number;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const glides = { duration: 200, easing: "cubic-bezier(0.2, 0, 0, 1)" } as const;
const gliding = "glide";
/** What stands aside for something that is dragged. */
const steppedAside = "aside";
/** How much of the copy shows. */
const faint = 0.5;
/** And of one that leaves a gap, so that nothing else shows what it is. */
const plain = 0.85;
/** A copy higher than this fades out below, so that the page shows where it would land. */
const highest = 320;

/** For what comes and goes at a press: over before the person is at the next thing. */
const fades = { duration: 120, easing: "ease-out" } as const;

/** Nothing moves: the person asked for that, or a story is tested (`still:` in globals.css). */
export const isStill = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches ||
  document.documentElement.hasAttribute("data-still");

/** Lets something that stands at its new place come there from `by` beside it. */
export function glide(
  element: Element,
  by: Point,
  from: { opacity?: number; zIndex?: number } = {},
): void {
  if (isStill() || (Math.abs(by.x) < 1 && Math.abs(by.y) < 1)) return;
  element.animate(
    [{ transform: `translate(${by.x}px, ${by.y}px)`, ...from }, { transform: "none" }],
    { ...glides, id: gliding },
  );
}

/** Lets something that is new at its place fade in there, from `by` beside it. */
export function appear(element: Element, by: Point = { x: 0, y: 0 }): void {
  if (isStill()) return;
  element.animate(
    [
      { opacity: 0, transform: `translate(${by.x}px, ${by.y}px)` },
      { opacity: 1, transform: "none" },
    ],
    { ...glides, id: gliding },
  );
}

/** Lets something grow or shrink along its height or its width, cut off where it ends meanwhile. */
export function resize(
  element: HTMLElement,
  along: "height" | "width",
  [from, to]: readonly [number, number],
): Animation | null {
  if (isStill() || Math.abs(from - to) < 1) return null;
  // Among others that share the width of a line, only its limits hold it to one.
  const at = (size: number) =>
    along === "height"
      ? { height: `${size}px`, overflowY: "clip" }
      : { width: `${size}px`, minWidth: `${size}px`, maxWidth: `${size}px`, overflowX: "clip" };
  return element.animate([at(from), at(to)], { ...glides, id: gliding });
}

/** Lets the columns of a grid go from these widths to those they have now. */
export function resizeTracks(
  grid: HTMLElement,
  [from, to]: readonly [readonly number[], readonly number[]],
): void {
  if (isStill() || from.every((width, index) => Math.abs(width - to[index]!) < 1)) return;
  const gridTemplateColumns = [from, to].map((widths) =>
    widths.map((width) => `${width}px`).join(" "),
  );
  grid.animate({ gridTemplateColumns }, { ...glides, id: gliding });
}

/**
 * For what is about to be taken off the page, while it is still there: once it is gone a
 * copy fades where it was. Nothing can press it, and nothing finds it.
 */
export function leave(
  element: HTMLElement,
  { to = {}, within = document.body }: { to?: Keyframe; within?: HTMLElement } = {},
): void {
  if (isStill()) return;
  const { left, top, width, height } = element.getBoundingClientRect();
  if (width === 0 || height === 0) return;
  const { color, backgroundColor, overflow, opacity, transformOrigin } = getComputedStyle(element);
  const copy = copyOf(element);
  for (const name of ["role", "tabindex", "data-state", "data-sheet"]) copy.removeAttribute(name);
  const scrolled = [element, ...element.querySelectorAll("*")].flatMap((each, index) =>
    each.scrollTop || each.scrollLeft ? [{ index, x: each.scrollLeft, y: each.scrollTop }] : [],
  );
  copy.dataset["slot"] = "leaving";
  copy.ariaHidden = "true";
  copy.inert = true;
  // Over all there is, as what is dragged: what it stood in may be gone too.
  copy.popover = "manual";
  Object.assign(copy.style, {
    position: "fixed",
    inset: "auto",
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${height}px`,
    minWidth: "0",
    minHeight: "0",
    maxWidth: "none",
    maxHeight: "none",
    margin: "0",
    translate: "none",
    animation: "none",
    pointerEvents: "none",
    color,
    backgroundColor,
    overflow,
    transformOrigin,
  });
  // Not if it is still there: then only its component was set up anew.
  queueMicrotask(() => {
    if (element.isConnected || !within.isConnected) return;
    within.append(copy);
    copy.showPopover();
    const parts = [copy, ...copy.querySelectorAll("*")];
    for (const { index, x, y } of scrolled) parts[index]?.scrollTo(x, y);
    const away = copy.animate([{ opacity }, { opacity: 0, ...to }], { ...fades, id: gliding });
    for (const end of ["finish", "cancel"]) away.addEventListener(end, () => copy.remove());
  });
}

/** Where something is in a stretch of lines that opens or shuts, from 0 at its top to 1 at its end. */
export interface Part {
  from: number;
  to: number;
  /** How far the line over the stretch comes or goes meanwhile. */
  by: Point;
}

/** What shows of it: beside it stands what belongs to it, such as the grip of a row. */
const seenWhole = "inset(0 -100vw)";
const seenNone = "inset(0 -100vw 100%)";

/** Lets a new line come to be seen as the ones under it make way, as in a `Fold`. */
export function unroll(line: Element, { from, to, by }: Part): void {
  if (isStill()) return;
  line.animate(
    [
      { offset: 0, clipPath: seenNone, transform: `translate(${by.x}px, ${by.y}px)` },
      { offset: from, clipPath: seenNone },
      { offset: to, clipPath: seenWhole },
      { offset: 1, clipPath: seenWhole, transform: "none" },
    ],
    { ...glides, id: gliding },
  );
}

/** Copies of what is in a list, made while all of it is there, for those that go from it. */
export class Copies {
  #copies = new Map<Element, HTMLElement>();
  #layer: HTMLElement;
  #within: HTMLElement;

  /** `room` is what they stand in: a copy shows no further than they did. */
  constructor(elements: Iterable<HTMLElement>, room: HTMLElement) {
    this.#within = room.parentElement ?? document.body;
    const sight = sightOf(room);
    this.#layer = layerAt(sight);
    this.#layer.dataset["slot"] = "leaving";
    this.#layer.style.overflow = "clip";
    for (const element of elements) {
      const box = element.getBoundingClientRect();
      if (box.bottom <= sight.top || box.top >= sight.top + sight.height) continue;
      this.#copies.set(element, placedCopy(element, box, sight));
    }
  }

  /**
   * Shows a copy of each of these, which are gone: it fades, or shuts as part of a stretch.
   * `aside` is how far the room has moved since.
   */
  show(gone: ReadonlyMap<Element, Part | null>, aside: Point): void {
    const shown = [...gone].flatMap(([element, part]) => {
      const copy = this.#copies.get(element);
      return copy ? [{ copy, part }] : [];
    });
    if (isStill() || shown.length === 0) return;
    this.#layer.style.translate = `${aside.x}px ${aside.y}px`;
    this.#layer.append(...shown.map(({ copy }) => copy));
    this.#within.append(this.#layer);
    this.#layer.showPopover();
    const ways = shown.map(({ copy, part }) => (part ? rollUp(copy, part) : fadeOut(copy)));
    void Promise.allSettled(ways.map(({ finished }) => finished)).then(() => this.drop());
  }

  drop(): void {
    this.#layer.remove();
  }
}

const fadeOut = (copy: HTMLElement) =>
  copy.animate({ opacity: 0 }, { ...fades, id: gliding, fill: "forwards" });

const rollUp = (copy: HTMLElement, { from, to, by }: Part) =>
  copy.animate(
    [
      { offset: 0, clipPath: seenWhole, transform: "none" },
      { offset: 1 - to, clipPath: seenWhole },
      { offset: 1 - from, clipPath: seenNone },
      { offset: 1, clipPath: seenNone, transform: `translate(${by.x}px, ${by.y}px)` },
    ],
    { ...glides, id: gliding, fill: "forwards" },
  );

/** What the person sees of what stands in here: the window, less what cuts it off. */
function sightOf(room: HTMLElement): Box {
  let [left, top, right, bottom] = [0, 0, innerWidth, innerHeight];
  for (let each: HTMLElement | null = room; each; each = each.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(each);
    const box = each.getBoundingClientRect();
    if (overflowX !== "visible") {
      [left, right] = [Math.max(left, box.left), Math.min(right, box.right)];
    }
    if (overflowY !== "visible") {
      [top, bottom] = [Math.max(top, box.top), Math.min(bottom, box.bottom)];
    }
  }
  return { left, top, width: Math.max(right - left, 0), height: Math.max(bottom - top, 0) };
}

/** Puts something that still glides or stands aside where it goes, so that it can be measured there. */
export function settled(element: Element): void {
  for (const each of element.getAnimations()) {
    if (each.id === gliding || each.id === steppedAside) each.cancel();
  }
}

/**
 * Lets something glide aside from where it is drawn now and stay there, or with null back to
 * its place. What is dragged leaves a gap: only its copy shows.
 */
export function standAside(element: Element, by: Point | null, isDragged: boolean): void {
  const { transform } = getComputedStyle(element);
  settled(element);
  const goes = by && (by.x !== 0 || by.y !== 0) ? `translate(${by.x}px, ${by.y}px)` : "none";
  const comes = transform === goes || (transform === "none" && goes === "none");
  if (comes && !isDragged) return;
  const hidden = isDragged ? { opacity: 0 } : {};
  element.animate(
    [
      { transform, ...hidden },
      { transform: goes, ...hidden },
    ],
    {
      ...glides,
      ...(isStill() && { duration: 0 }),
      id: steppedAside,
      fill: by ? "forwards" : "none",
    },
  );
}

/** Resolves once nothing in here glides any more; null when nothing does, so that all of it can be measured. */
export function settling(within: Element): Promise<unknown> | null {
  const all = within.getAnimations({ subtree: true }).filter(({ id }) => id === gliding);
  return all.length > 0 ? Promise.allSettled(all.map(({ finished }) => finished)) : null;
}

export interface Lifted {
  /** Takes the copy to where the pointer is now. */
  follow: (pointer: Point) => void;
  /** Where its top left corner is in the window. */
  corner: () => Point;
  /** How much of the copy shows, for what glides on from there. */
  opacity: number;
  /** Takes it away: what it is a copy of glides on from there. */
  drop: () => void;
  /** Lets it go back to where it came from. */
  putBack: () => void;
}

/**
 * Makes a copy of these elements that follows the pointer. It is put into `within`, whose
 * fonts and colours it takes, but lies over everything there is.
 */
export function lift(
  elements: readonly HTMLElement[],
  {
    within,
    pointer,
    className = "",
    leavesGap = false,
  }: { within: HTMLElement; pointer: Point; className?: string; leavesGap?: boolean },
): Lifted {
  const boxes = elements.map((element) => element.getBoundingClientRect());
  const left = Math.min(...boxes.map((box) => box.left));
  const top = Math.min(...boxes.map((box) => box.top));
  const width = Math.max(...boxes.map((box) => box.right)) - left;
  const height = Math.max(...boxes.map((box) => box.bottom)) - top;

  const opacity = leavesGap ? plain : faint;
  const copy = layerAt({ left, top, width, height });
  copy.className = className;
  copy.dataset["slot"] = "lifted";
  copy.style.opacity = String(opacity);
  copy.append(
    ...elements.map((element, index) => placedCopy(element, boxes[index]!, { left, top })),
  );
  if (height > highest) {
    // A mask cuts off what stands beside the box too, such as the bullets of a list.
    copy.style.maskImage = `linear-gradient(black ${highest / 2}px, transparent ${highest}px)`;
    copy.style.maskClip = "no-clip";
  }
  within.append(copy);
  copy.showPopover();

  let by: Point = { x: 0, y: 0 };
  return {
    follow: ({ x, y }) => {
      by = { x: x - pointer.x, y: y - pointer.y };
      copy.style.transform = `translate(${by.x}px, ${by.y}px)`;
    },
    opacity,
    corner: () => ({ x: left + by.x, y: top + by.y }),
    drop: () => copy.remove(),
    putBack: () => {
      if (isStill()) return copy.remove();
      const back = copy.animate({ transform: "none", opacity: 0 }, glides);
      for (const end of ["finish", "cancel"]) back.addEventListener(end, () => copy.remove());
    },
  };
}

/** What copies lie in, over everything there is: nothing cuts it off, and nothing can press it. */
function layerAt({ left, top, width, height }: Box): HTMLElement {
  const layer = document.createElement("div");
  layer.ariaHidden = "true";
  layer.inert = true;
  // In the browser's top layer what it stands in can't move it either.
  layer.popover = "manual";
  Object.assign(layer.style, {
    position: "fixed",
    inset: "auto",
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${height}px`,
    minHeight: "0",
    margin: "0",
    padding: "0",
    border: "0",
    overflow: "visible",
    background: "none",
    color: "inherit",
    pointerEvents: "none",
  });
  return layer;
}

/** A copy that stands in such a layer where the thing itself is in the window. */
function placedCopy(
  element: HTMLElement,
  box: DOMRect,
  layer: Pick<Box, "left" | "top">,
): HTMLElement {
  const own = element instanceof HTMLTableRowElement ? rowOf(element) : copyOf(element);
  Object.assign(own.style, {
    position: "absolute",
    left: `${box.left - layer.left}px`,
    top: `${box.top - layer.top}px`,
    width: `${box.width}px`,
    // Out of a line it stretched to it would be only as high as its words.
    minHeight: `${box.height}px`,
    margin: "0",
  });
  // Out of its table a cell is only as high as its words.
  if (element instanceof HTMLTableCellElement) {
    Object.assign(own.style, { boxSizing: "border-box", height: `${box.height}px` });
  }
  return own;
}

/** What something is found by: a copy is none of it. */
const marks = [
  "id",
  "name",
  "contenteditable",
  "data-marked",
  "data-place",
  "data-drag-source",
  "data-row",
  "data-line",
  "data-view",
  "data-tile",
  "data-focus",
  "data-tree-item",
  "data-property-name",
];

/** Keeps something that only looks like itself from being found as it. */
export function unmark(element: HTMLElement) {
  // A second radio button by the same name would take the first one's mark away.
  for (const name of marks) element.removeAttribute(name);
  element.classList.remove("ProseMirror-selectednode", "selectedCell");
}

/** What it looks like, without what makes it one of its kind: ids, names, and what runs in it. */
function copyOf(element: HTMLElement): HTMLElement {
  const copy = element.cloneNode(true) as HTMLElement;
  for (const each of [copy, ...copy.querySelectorAll<HTMLElement>("*")]) unmark(each);
  for (const frame of copy.querySelectorAll("iframe")) {
    const box = document.createElement("div");
    box.className = frame.className;
    box.style.cssText = frame.style.cssText;
    frame.replaceWith(box);
  }
  const drawn = element.querySelectorAll("canvas");
  for (const [index, canvas] of copy.querySelectorAll("canvas").entries()) {
    canvas.getContext("2d")?.drawImage(drawn[index]!, 0, 0);
  }
  if (!(element instanceof HTMLLIElement) || !element.parentElement) return copy;
  // An item has its bullet or its number from the list it is in.
  const list = element.parentElement;
  const around = list.cloneNode(false) as HTMLElement;
  // It has the width that the item had among the others.
  Object.assign(around.style, { display: "block", padding: "0" });
  if (list instanceof HTMLOListElement) {
    (copy as HTMLLIElement).value = list.start + [...list.children].indexOf(element);
  }
  // Nor does it go by the box it stood in: the calendar's are as wide as so many of its days.
  Object.assign(copy.style, { margin: "0", position: "relative", inset: "auto", width: "100%" });
  if (copy.style.height) copy.style.height = `${element.getBoundingClientRect().height}px`;
  around.append(copy);
  return around;
}

/** A row of a table, in a table of its own. What stays in sight as the table scrolls does here too. */
function rowOf(row: HTMLTableRowElement): HTMLElement {
  const copy = copyOf(row);
  const start = row.getBoundingClientRect().left;
  let across = 0;
  for (const [index, cell] of [...row.cells].entries()) {
    const { left, width } = cell.getBoundingClientRect();
    const own = copy.children[index] as HTMLElement;
    const sizes = { width: `${width}px`, minWidth: `${width}px`, maxWidth: `${width}px` };
    // What stays in sight has a ground of its own, which would lie over the line where it lands.
    Object.assign(own.style, { ...sizes, boxSizing: "border-box", backgroundColor: "transparent" });
    const aside = left - start - across;
    if (Math.abs(aside) >= 1)
      Object.assign(own.style, { position: "relative", left: `${aside}px` });
    across += width;
  }
  const table = row.closest("table")!.cloneNode(false) as HTMLElement;
  const section = row.parentElement!.cloneNode(false) as HTMLElement;
  section.append(copy);
  table.append(section);
  unmark(table);
  unmark(section);
  // Of a table that scrolls sideways only what is in sight.
  const seen = row.closest("table")!.parentElement!.getBoundingClientRect();
  const { left, right } = row.getBoundingClientRect();
  if (left < seen.left - 1 || right > seen.right + 1) {
    table.style.clipPath = `inset(0 ${Math.max(right - seen.right, 0)}px 0 ${Math.max(seen.left - left, 0)}px)`;
  }
  return table;
}
