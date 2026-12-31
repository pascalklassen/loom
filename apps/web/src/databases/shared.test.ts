import { expect, test, vi } from "vitest";
import { shared } from "./shared.ts";

test("The same things are worked out once, and others anew", () => {
  const work = vi.fn<(of: { rows: number }, day: string) => object>((of, day) => ({
    rows: of.rows,
    day,
  }));
  const once = shared(work);
  const [tasks, specs] = [{ rows: 1 }, { rows: 1 }];
  const answer = once(tasks, "Monday");
  expect(once(tasks, "Monday")).toBe(answer);
  expect(once(tasks, "Tuesday")).toEqual({ rows: 1, day: "Tuesday" });
  // Two Views that differ don't take the answer from each other.
  expect(once(tasks, "Monday")).toBe(answer);
  expect(once(specs, "Monday")).not.toBe(answer);
  expect(work).toHaveBeenCalledTimes(3);
});

test("Of many different askings the last ones are kept", () => {
  const work = vi.fn<(of: object, day: number) => number>((_of, day) => day);
  const once = shared(work);
  const tasks = {};
  for (const day of [1, 2, 3, 4, 5]) once(tasks, day);
  once(tasks, 5);
  expect(work).toHaveBeenCalledTimes(5);
  once(tasks, 1);
  expect(work).toHaveBeenCalledTimes(6);
});
