import { expect, test } from "vitest";
import { isPlace, mayHave, mayNavigate, opensExternally, opensInLoom } from "./navigation.ts";

const origin = "http://127.0.0.1:4000";

test("the window navigates only within the server's origin", () => {
  expect(mayNavigate("http://127.0.0.1:4000/ticks?rate=2", origin)).toBe(true);
  expect(mayNavigate("http://127.0.0.1:4001/", origin)).toBe(false);
  expect(mayNavigate("http://localhost:4000/", origin)).toBe(false);
  expect(mayNavigate("https://example.com/", origin)).toBe(false);
  expect(mayNavigate("file:///C:/Windows/", origin)).toBe(false);
  expect(mayNavigate("not a url", origin)).toBe(false);
});

test("a website that shows in a Page gets the whole screen, and nothing of the computer's", () => {
  const website = "https://example.com/video";
  expect(mayHave("fullscreen", website, origin)).toBe(true);
  for (const permission of ["media", "notifications", "geolocation", "openExternal"]) {
    expect(mayHave(permission, website, origin)).toBe(false);
    expect(mayHave(permission, `${origin}/today`, origin)).toBe(true);
  }
  // Some requests of Loom's own page don't say where they come from.
  expect(mayHave("clipboard-sanitized-write", "", origin)).toBe(true);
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

test("a place in Loom opens in another window, and what the server answers itself doesn't", () => {
  for (const place of ["/", "/today", "/pages/0a1b?view=2c#beds", "/projects/a/chats/b"]) {
    expect(isPlace(origin + place, origin)).toBe(true);
  }
  for (const other of ["/exports/0a1b", "/login", "/attachments/0a/notes", "/manifest.json"]) {
    expect(isPlace(origin + other, origin)).toBe(false);
  }
  expect(isPlace("https://example.com/today", origin)).toBe(false);
});

test("a link that a Page may have opens in the system's own program", () => {
  expect(opensExternally("https://github.com/", origin)).toBe("https://github.com/");
  expect(opensExternally("http://nas.local:8080/beans", origin)).toBe(
    "http://nas.local:8080/beans",
  );
  expect(opensExternally("mailto:anna@example.com?subject=Beans", origin)).toBe(
    "mailto:anna@example.com?subject=Beans",
  );
  expect(opensExternally("tel:+4930123456", origin)).toBe("tel:+4930123456");
});

test.each([
  "file:///C:/Windows/System32/calc.exe",
  "javascript:alert(1)",
  "data:text/html,beans",
  "smb://nas.local/share",
  "ms-settings:",
  "vscode://file/etc/passwd",
  "ssh://nas.local",
  "\\\\nas.local\\share",
  "not a url",
  "",
  // The system's browser isn't signed in to Loom.
  `${origin}/settings`,
])("%s doesn't", (url) => {
  expect(opensExternally(url, origin)).toBeNull();
});
