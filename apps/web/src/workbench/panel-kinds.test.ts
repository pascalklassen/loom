import { expect, test } from "vitest";
import { fileTabOf, panelId } from "./panel-kinds.ts";

test("an image opens in an image tab, whatever the case of its extension", () => {
  expect(fileTabOf("assets/logo.png")).toEqual({ kind: "image", path: "assets/logo.png" });
  expect(fileTabOf("Photo.JPEG").kind).toBe("image");
  expect(fileTabOf("icons/mark.svg").kind).toBe("image");
});

test("markdown opens rendered in a markdown tab", () => {
  expect(fileTabOf("README.md")).toEqual({ kind: "markdown", path: "README.md" });
  expect(fileTabOf("docs/NOTES.markdown").kind).toBe("markdown");
});

test("anything else opens in a file tab", () => {
  expect(fileTabOf("src/app.ts").kind).toBe("file");
  expect(fileTabOf("png").kind).toBe("file");
  expect(fileTabOf("assets.png/readme").kind).toBe("file");
  expect(fileTabOf("notes.md.txt").kind).toBe("file");
});

test("the tab's id names its kind, so the URL reopens the same view", () => {
  expect(panelId(fileTabOf("README.md"))).toBe("markdown:README.md");
  expect(panelId(fileTabOf("logo.png"))).toBe("image:logo.png");
});
