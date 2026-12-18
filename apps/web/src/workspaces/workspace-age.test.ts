import { expect, test } from "vitest";
import { shortAge } from "./workspace-age.ts";

const minute = 60_000;
const now = Date.UTC(2026, 11, 18, 12);

test("a short age steps from now to minutes, hours, days, then a date", () => {
  expect(shortAge(now - 20_000, now)).toBe("now");
  expect(shortAge(now - 5 * minute, now)).toBe("5m");
  expect(shortAge(now - 3 * 60 * minute, now)).toBe("3h");
  expect(shortAge(now - 4 * 24 * 60 * minute, now)).toBe("4d");
  expect(shortAge(now - 30 * 24 * 60 * minute, now)).not.toMatch(/^\d+[mhd]$/);
});
