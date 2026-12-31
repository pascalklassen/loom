import { expect, test } from "vitest";
import { titleOfCopy } from "./copy-page.ts";

test("a duplicate has the next number that is free", () => {
  expect(titleOfCopy("Plan", ["Plan"])).toBe("Plan (2)");
  expect(titleOfCopy("Plan", ["Plan", "Plan (2)", "Plan (3)"])).toBe("Plan (4)");
  expect(titleOfCopy("Plan (2)", ["Plan", "Plan (2)"])).toBe("Plan (3)");
  expect(titleOfCopy("Plan (2)", ["Plan (2)", "Plan (3)"])).toBe("Plan (4)");
});

test("a year in brackets is part of the name, and no title stays none", () => {
  expect(titleOfCopy("Budget (2026)", ["Budget (2026)"])).toBe("Budget (2026) (2)");
  expect(titleOfCopy("(2)", ["(2)"])).toBe("(2) (2)");
  expect(titleOfCopy("", [""])).toBe("");
});
