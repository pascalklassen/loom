import { expect, test } from "vitest";
import { cn } from "./class-names.ts";

test("a text step survives a following colour class", () => {
  expect(cn("text-2xs", "text-muted-foreground")).toBe("text-2xs text-muted-foreground");
  expect(cn("text-row text-destructive")).toBe("text-row text-destructive");
});

test("a later text step replaces an earlier size", () => {
  expect(cn("text-xs", "text-row")).toBe("text-row");
  expect(cn("text-row", "text-page-title")).toBe("text-page-title");
});

test("a later shadow or row height replaces an earlier one", () => {
  expect(cn("shadow-card", "shadow-none")).toBe("shadow-none");
  expect(cn("h-8", "h-list-row")).toBe("h-list-row");
});
