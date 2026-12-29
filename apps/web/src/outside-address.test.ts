// @vitest-environment happy-dom
import { attachmentUrl } from "@loom/contract";
import { expect, test } from "vitest";
import { markdownText } from "./chats/message-text.ts";
import { isLoomsPicture, outsideAddress } from "./outside-address.ts";

const { origin } = window.location;

test.each([
  ["another website", "https://example.com/a?b=c", "https://example.com/a?b=c"],
  [
    "another website without its scheme",
    "//example.com/a",
    expect.stringMatching(/example\.com\/a$/),
  ],
  ["the same after a backslash", "/\\example.com/a", expect.stringMatching(/example\.com\/a$/)],
  ["this computer at another port", "http://localhost:1/a", "http://localhost:1/a"],
  ["another website without encryption", "http://example.com/a?b", "http://example.com/a?b"],
  ["a call", "tel:+4930123456", "tel:+4930123456"],
  ["a mail", "mailto:someone@example.com", "mailto:someone@example.com"],
  ["a sign-in before the host", `${origin}@example.com/`, expect.stringContaining("@example.com")],
  ["what is no address", "https://", "https://"],
  ["a place of Loom's", "/pages/1", null],
  ["a place of Loom's in full", `${origin}/pages/1`, null],
  ["part of what shows", "#top", null],
  ["none", undefined, null],
])("%s", (_what, address, leadsTo) => {
  expect(outsideAddress(address)).toEqual(leadsTo);
});

test("a picture from elsewhere reads as the words that stand for it", () => {
  expect(markdownText("See ![a map](https://example.com/map.png) and ![](//example.com/b)")).toBe(
    "See [a map] and [image]",
  );
});

test("a message shows only a picture that Loom has", () => {
  const picture = attachmentUrl("ab".repeat(32), "gauge.png");
  expect([picture, origin + picture].map(isLoomsPicture)).toEqual([true, true]);
  for (const other of [`//example.com${picture}`, `https://example.com${picture}`, "logo.png"]) {
    expect([other, isLoomsPicture(other)]).toEqual([other, false]);
  }
  expect(markdownText(`![Gauge](${picture}) and ![Logo](docs/logo.png)`)).toBe("and [Logo]");
});
