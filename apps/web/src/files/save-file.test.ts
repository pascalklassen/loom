// @vitest-environment happy-dom
// Saves of one draft go one at a time (plan phase 8, editing): a second
// Ctrl S while the first is on its way waits for it, so it starts from the
// file the first one wrote rather than the one both began with.

import { expect, test } from "vitest";
import { oneAtATime } from "./save-file.ts";

test("a second run for the same key waits for the first; another key doesn't", async () => {
  const order: string[] = [];
  let finishFirst!: () => void;
  const first = oneAtATime("a", async () => {
    order.push("first starts");
    await new Promise<void>((resolve) => (finishFirst = resolve));
    order.push("first ends");
    return 1;
  });
  const second = oneAtATime("a", async () => {
    order.push("second starts");
    return 2;
  });
  const other = oneAtATime("b", async () => {
    order.push("other starts");
    return 3;
  });
  await other;
  await Promise.resolve();
  expect(order).toEqual(["first starts", "other starts"]);
  finishFirst();
  expect(await Promise.all([first, second])).toEqual([1, 2]);
  expect(order).toEqual(["first starts", "other starts", "first ends", "second starts"]);
});

test("a run that fails doesn't keep the next one from running", async () => {
  const failed = oneAtATime("c", async () => Promise.reject(new Error("down")));
  const next = oneAtATime("c", async () => "ran");
  await expect(failed).rejects.toThrow("down");
  await expect(next).resolves.toBe("ran");
});
