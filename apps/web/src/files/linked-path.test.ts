import { expect, test } from "vitest";
import { linkedPath } from "./linked-path.ts";

test("a relative link is read from the linking file's folder", () => {
  expect(linkedPath("docs/guide.md", "setup.md")).toBe("docs/setup.md");
  expect(linkedPath("docs/guide.md", "./img/shot.png")).toBe("docs/img/shot.png");
  expect(linkedPath("docs/guide.md", "../README.md")).toBe("README.md");
  expect(linkedPath("README.md", "docs/a%20b.md")).toBe("docs/a b.md");
});

test("a link from the checkout's root starts at the root", () => {
  expect(linkedPath("docs/guide.md", "/assets/logo.png")).toBe("assets/logo.png");
});

test("a heading or query on a link is dropped", () => {
  expect(linkedPath("docs/guide.md", "setup.md#install")).toBe("docs/setup.md");
  expect(linkedPath("docs/guide.md", "logo.png?raw=true")).toBe("docs/logo.png");
});

test("a link that leaves the checkout, an address elsewhere or a heading here names no file", () => {
  expect(linkedPath("docs/guide.md", "../../outside.md")).toBeNull();
  expect(linkedPath("README.md", "https://example.com/a.md")).toBeNull();
  expect(linkedPath("README.md", "mailto:someone@example.com")).toBeNull();
  expect(linkedPath("README.md", "//example.com/a.png")).toBeNull();
  expect(linkedPath("README.md", "#usage")).toBeNull();
  expect(linkedPath("README.md", "")).toBeNull();
});
