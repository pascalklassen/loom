import { expect, test } from "vitest";
import { mayNavigate, opensExternally, opensInLoom } from "./navigation.ts";

const origin = "http://127.0.0.1:4000";

test("the window navigates only within the server's origin", () => {
  expect(mayNavigate("http://127.0.0.1:4000/ticks?rate=2", origin)).toBe(true);
  expect(mayNavigate("http://127.0.0.1:4001/", origin)).toBe(false);
  expect(mayNavigate("http://localhost:4000/", origin)).toBe(false);
  expect(mayNavigate("https://example.com/", origin)).toBe(false);
  expect(mayNavigate("file:///C:/Windows/", origin)).toBe(false);
  expect(mayNavigate("not a url", origin)).toBe(false);
});

test("a PDF in a Page opens in a window of Loom's own, and nothing else does", () => {
  const attachment = `${origin}/attachments/${"0a".repeat(32)}`;
  expect(opensInLoom(`${attachment}/Seed%20order.PDF`, origin)).toBe(true);
  expect(opensInLoom(`${attachment}/page.html`, origin)).toBe(false);
  expect(opensInLoom(`${attachment}/page.html?a.pdf`, origin)).toBe(false);
  expect(opensInLoom(`${origin}/settings`, origin)).toBe(false);
  expect(opensInLoom(`${origin}/attachments/../a.pdf`, origin)).toBe(false);
  expect(opensInLoom(`https://example.com/attachments/${"0a".repeat(32)}/a.pdf`, origin)).toBe(
    false,
  );
});

test("only https links open in the OS browser", () => {
  expect(opensExternally("https://github.com/")).toBe(true);
  expect(opensExternally("http://example.com/")).toBe(false);
  expect(opensExternally("file:///C:/")).toBe(false);
  expect(opensExternally("javascript:alert(1)")).toBe(false);
});
