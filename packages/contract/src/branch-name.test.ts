import { expect, test } from "vitest";
import { branchNameFor, freeBranchName, itemReference, slugFrom } from "./branch-name.ts";

test("a slug drops accents and emoji", () => {
  expect(slugFrom("🐛 Fix the Login")).toBe("fix-the-login");
  expect(slugFrom("Café")).toBe("cafe");
});

test("a branch Loom makes is <prefix>/<slug>, or the slug alone", () => {
  expect(branchNameFor("ada", "Fix login")).toBe("ada/fix-login");
  expect(branchNameFor(null, "Fix login")).toBe("fix-login");
});

test("a taken name gets -2, -3, as the server gives it", () => {
  expect(freeBranchName("ada", "Fix login", new Set())).toBe("ada/fix-login");
  expect(freeBranchName("ada", "Fix login", new Set(["ada/fix-login", "ada/fix-login-2"]))).toBe(
    "ada/fix-login-3",
  );
});

test("#12, 12 and an issue's or PR's URL name one item", () => {
  expect(itemReference("#12")).toEqual({ number: 12 });
  expect(itemReference("12")).toEqual({ number: 12 });
  expect(itemReference("https://github.com/ada/shop/issues/12")).toEqual({
    number: 12,
    kind: "issue",
    repo: "ada/shop",
  });
  expect(itemReference("https://github.com/ada/shop/pull/7/files")).toEqual({
    number: 7,
    kind: "pr",
    repo: "ada/shop",
  });
  expect(itemReference("login")).toBeNull();
  expect(itemReference("https://github.com/ada/shop")).toBeNull();
});
