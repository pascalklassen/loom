// The others make room for what is dragged, as they would stand once it is dropped. Nothing
// is in another order until then: each is only drawn aside, and what is dragged leaves a gap.

import { settled, standAside, type Point } from "@loom/ui/lib/motion";

/** Where it stands by itself, wherever it is drawn as it moves. */
export function resting(element: Element): DOMRect {
  const { x, y, width, height } = element.getBoundingClientRect();
  const { transform } = getComputedStyle(element);
  if (transform === "none") return new DOMRect(x, y, width, height);
  const { e, f } = new DOMMatrix(transform);
  return new DOMRect(x - e, y - f, width, height);
}

type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom" | "width" | "height">;
const isAbout = (one: number, other: number) => Math.abs(one - other) < 1.5;
/** Whether each begins where the one before it has ended. */
const areInLine = (
  boxes: readonly Box[],
  [start, end]: readonly ["left", "right"] | readonly ["top", "bottom"],
) => boxes.every((box, index) => index === 0 || box[start] > boxes[index - 1]![end] - 1.5);

/**
 * How far each goes aside once they stand in this order, which has their places in `boxes`.
 * Null where that can't be said beforehand: of several sizes that go on in a next line.
 */
export function asides(boxes: readonly Box[], order: readonly number[]): Point[] | null {
  const by = boxes.map((): Point => ({ x: 0, y: 0 }));
  const [first] = boxes;
  if (!first) return by;

  // One under the other or side by side, what is between two stays between those places.
  const isDown = areInLine(boxes, ["top", "bottom"]);
  if (isDown || areInLine(boxes, ["left", "right"])) {
    const [start, end, size] = isDown
      ? (["top", "bottom", "height"] as const)
      : (["left", "right", "width"] as const);
    let at: number = first[start];
    for (const [place, index] of order.entries()) {
      const box = boxes[index]!;
      by[index] = isDown ? { x: 0, y: at - box.top } : { x: at - box.left, y: 0 };
      const next = boxes[place + 1];
      at += box[size] + (next ? next[start] - boxes[place]![end] : 0);
    }
    return by;
  }

  // In a grid each line is as high as what is highest in it.
  if (!boxes.every(({ width }) => isAbout(width, first.width))) return null;
  const inLine = boxes.findIndex(({ top }) => !isAbout(top, first.top));
  const between = boxes[inLine]!.top - first.bottom;
  let top = first.top;
  for (let place = 0; place < order.length; place += inLine) {
    const line = order.slice(place, place + inLine);
    for (const [nth, index] of line.entries()) {
      const box = boxes[index]!;
      by[index] = { x: boxes[nth]!.left - box.left, y: top - box.top };
    }
    top += Math.max(...line.map((index) => boxes[index]!.height)) + between;
  }
  return by;
}

/** One of those that stand in an order: all it is drawn as, the first of which says where. */
export type Drawn = readonly Element[];

/** Whether they can make room, so that no line has to say where a drop goes. */
export const canMakeRoom = (all: readonly Drawn[]): boolean =>
  all.every(([first]) => first !== undefined) &&
  asides(
    all.map(([first]) => resting(first!)),
    all.map((_, index) => index),
  ) !== null;

/** Draws all of them as they stand in this order, with a gap where the dragged one goes. */
export function makeRoom(all: readonly Drawn[], order: readonly number[], dragged: number): void {
  const by = asides(
    all.map(([first]) => resting(first!)),
    order,
  );
  for (const [index, elements] of all.entries()) {
    for (const element of elements) {
      standAside(element, by?.[index] ?? { x: 0, y: 0 }, index === dragged);
    }
  }
}

/** Lets all of them go back to where they stand. */
export function closeRoom(all: readonly Drawn[]): void {
  for (const elements of all) for (const element of elements) standAside(element, null, false);
}

/** Takes them there at once, to be measured or to glide on from elsewhere. */
export function leaveRoom(all: readonly Drawn[]): void {
  for (const element of all.flat()) settled(element);
}
