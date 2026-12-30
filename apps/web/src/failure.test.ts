import { ORPCError } from "@orpc/client";
import { afterEach, expect, test } from "vitest";
import { whyFailed, withReason } from "./failure.ts";
import { useConnection } from "./rpc/connection.ts";

afterEach(() => useConnection.setState({ open: true }));

test.each([
  ["Chrome", "Failed to fetch"],
  ["Firefox", "NetworkError when attempting to fetch resource."],
  ["Safari", "Load failed"],
])("Without the server it says so, and not what %s calls it", (_browser, words) => {
  expect(whyFailed(new TypeError(words))).toBe("Loom can't be reached.");
});

test("With the live connection gone, a call that breaks off says the same", () => {
  useConnection.setState({ open: false });
  expect(whyFailed(new Error("Cannot parse response body"))).toBe("Loom can't be reached.");
});

test("What the server wrote for the person stays as it is, also while the live connection is gone", () => {
  const refused = new ORPCError("CONFLICT", { message: "The Workspace is closing." });
  expect(whyFailed(refused)).toBe("The Workspace is closing.");
  useConnection.setState({ open: false });
  expect(whyFailed(refused)).toBe("The Workspace is closing.");
});

test("A failure nobody foresaw has no words of the protocol's", () => {
  const plain = "Something went wrong in Loom.";
  expect(whyFailed(new ORPCError("INTERNAL_SERVER_ERROR"))).toBe(plain);
  expect(
    whyFailed(new ORPCError("INTERNAL_SERVER_ERROR", { message: "Internal server error" })),
  ).toBe(plain);
  expect(whyFailed(new ORPCError("BAD_REQUEST", { message: "Input validation failed" }))).toBe(
    plain,
  );
  expect(whyFailed(new ORPCError("NOT_FOUND"))).toBe(plain);
});

test("What the browser itself refuses is said in Loom's words", () => {
  const refused = new DOMException("Registration failed - push service error", "AbortError");
  expect(whyFailed(refused)).toBe("This browser couldn't do it.");
});

test("A line says what failed, and why, as one sentence", () => {
  const refused = new ORPCError("BAD_REQUEST", { message: "loom has no branch try-things" });
  expect(withReason("Couldn't save", refused)).toBe(
    "Couldn't save: loom has no branch try-things.",
  );
});
