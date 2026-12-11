import { ORPCError } from "@orpc/client";
import { expect, test } from "vitest";
import { refusalOf } from "./workspace-refusal.ts";

test("a CONFLICT's code is read from its data, not its words", () => {
  const uncommitted = new ORPCError("CONFLICT", {
    message: "Anything at all",
    data: { reason: "uncommitted-changes" },
  });
  expect(refusalOf(uncommitted)).toBe("uncommitted-changes");
});

test("an error without a known code has no refusal", () => {
  expect(refusalOf(new ORPCError("CONFLICT", { message: "uncommitted" }))).toBeUndefined();
  expect(
    refusalOf(new ORPCError("CONFLICT", { message: "x", data: { reason: "made-up" } })),
  ).toBeUndefined();
  expect(
    refusalOf(new ORPCError("NOT_FOUND", { message: "x", data: { reason: "not-ready" } })),
  ).toBeUndefined();
  expect(refusalOf(new Error("override"))).toBeUndefined();
});
