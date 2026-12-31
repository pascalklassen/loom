import { expect, test } from "vitest";
import { asides } from "./room.ts";

const box = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
});

test("in a list each goes aside by the height of what is dragged past it", () => {
  // The room between the second and the third stays between those places.
  const boxes = [box(0, 0, 100, 20), box(0, 20, 100, 40), box(0, 70, 100, 30)];
  expect(asides(boxes, [1, 2, 0])).toEqual([
    { x: 0, y: 80 },
    { x: 0, y: -20 },
    { x: 0, y: -30 },
  ]);
});

test("side by side they go aside by its width", () => {
  const boxes = [box(0, 0, 50, 20), box(52, 0, 80, 20), box(134, 0, 30, 20)];
  expect(asides(boxes, [2, 0, 1])).toEqual([
    { x: 32, y: 0 },
    { x: 32, y: 0 },
    { x: -134, y: 0 },
  ]);
});

test("in a grid they go on in the next line, each as high as what is highest in it", () => {
  const boxes = [box(0, 0, 50, 20), box(60, 0, 50, 20), box(0, 30, 50, 40), box(60, 30, 50, 40)];
  expect(asides(boxes, [2, 0, 1, 3])).toEqual([
    { x: 60, y: 0 },
    { x: -60, y: 50 },
    { x: 0, y: -30 },
    { x: 0, y: 20 },
  ]);
});

test("of several sizes that go on in a next line it can't be said", () => {
  const boxes = [box(0, 0, 50, 20), box(60, 0, 90, 20), box(0, 30, 70, 20)];
  expect(asides(boxes, [0, 1, 2])).toBeNull();
});
