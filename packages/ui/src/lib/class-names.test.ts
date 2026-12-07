import { expect, test } from "vitest";
import { cn } from "./class-names.ts";

test("a text step survives a following colour class", () => {
  expect(cn("text-2xs", "text-muted-foreground")).toBe("text-2xs text-muted-foreground");
  expect(cn("text-row text-destructive")).toBe("text-row text-destructive");
});

test("a later text step replaces an earlier size", () => {
  expect(cn("text-sm", "text-row")).toBe("text-row");
});
