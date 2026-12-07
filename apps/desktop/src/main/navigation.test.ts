import { expect, test } from "vitest";
import { mayNavigate, opensExternally } from "./navigation.ts";

const origin = "http://127.0.0.1:4000";

test("the window navigates only within the server's origin", () => {
  expect(mayNavigate("http://127.0.0.1:4000/ticks?rate=2", origin)).toBe(true);
  expect(mayNavigate("http://127.0.0.1:4001/", origin)).toBe(false);
  expect(mayNavigate("http://localhost:4000/", origin)).toBe(false);
  expect(mayNavigate("https://example.com/", origin)).toBe(false);
  expect(mayNavigate("file:///C:/Windows/", origin)).toBe(false);
  expect(mayNavigate("not a url", origin)).toBe(false);
});

test("only https links open in the OS browser", () => {
  expect(opensExternally("https://github.com/")).toBe(true);
  expect(opensExternally("http://example.com/")).toBe(false);
  expect(opensExternally("file:///C:/")).toBe(false);
  expect(opensExternally("javascript:alert(1)")).toBe(false);
});
