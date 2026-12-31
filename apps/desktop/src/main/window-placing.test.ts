import { expect, test } from "vitest";
import { besideWindow } from "./window-placing.ts";

const screen = { x: 0, y: 0, width: 1920, height: 1040 };

test("another window is as large as the one it comes from, and a step beside it", () => {
  expect(besideWindow({ x: 100, y: 80, width: 1200, height: 800 }, screen)).toEqual({
    x: 132,
    y: 112,
    width: 1200,
    height: 800,
  });
});

test("one that would leave the screen starts again at that edge", () => {
  expect(besideWindow({ x: 700, y: 80, width: 1200, height: 800 }, screen)).toMatchObject({
    x: 0,
    y: 112,
  });
  expect(besideWindow({ x: 100, y: 230, width: 1200, height: 800 }, screen)).toMatchObject({
    x: 132,
    y: 0,
  });
});

test("on a second screen it stays there, and is never larger than that", () => {
  const second = { x: 1920, y: 200, width: 1280, height: 680 };
  expect(besideWindow({ x: 1950, y: 210, width: 1600, height: 900 }, second)).toEqual({
    x: 1920,
    y: 200,
    width: 1280,
    height: 680,
  });
});
