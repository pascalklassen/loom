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

test("a later shadow, or height of a row or a control, replaces an earlier one", () => {
  expect(cn("shadow-card", "shadow-none")).toBe("shadow-none");
  expect(cn("h-8", "h-list-row")).toBe("h-list-row");
  expect(cn("h-control", "h-control-sm")).toBe("h-control-sm");
  expect(cn("size-control-lg", "size-6")).toBe("size-6");
});

test("a scrollbar's room is the padding at its side", () => {
  expect(cn("px-2", "scroll-room-2")).toBe("px-2 scroll-room-2");
  expect(cn("scroll-room-1", "scroll-room-0")).toBe("scroll-room-0");
  expect(cn("scroll-room-1", "pr-3")).toBe("pr-3");
});
