import { expect, test } from "vitest";
import { canRunBlocks } from "./can-run.ts";

const browser = (brand: string, version: string) => ({
  userAgentData: {
    brands: [
      { brand: "Not A Brand", version: "999" },
      { brand, version },
    ],
  },
});

test("a block runs only where its frame is locked", () => {
  expect(canRunBlocks(browser("Chromium", "152"))).toBe(true);
  expect(canRunBlocks(browser("Chromium", "151"))).toBe(false);
  expect(canRunBlocks(browser("Another", "200"))).toBe(false);
  // Firefox and Safari say no brands.
  expect(canRunBlocks({})).toBe(false);
});
