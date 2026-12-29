// @vitest-environment happy-dom
import { describe, expect, test } from "vitest";
import { samplePage } from "../pages/page-samples.ts";
import { mentionChoices } from "./mention-choices.ts";

const id = (last: number) => `9e000000-0000-4000-8000-00000000000${last}`;
const pages = [
  samplePage(id(1), "Landing", 50),
  samplePage(id(2), "Plan for landing", 5),
  samplePage(id(3), "Landing card", 1, { projectId: "docs" }),
  samplePage(id(4), "Beans", 20),
  samplePage(id(5), "", 2),
];
const paths = [
  "src/land/index.ts",
  "docs/landing-notes.md",
  "src/landing.ts",
  "landing.png",
  "test/landing.test.ts",
  "README.md",
];

const offered = (
  words: string,
  files: readonly string[] = paths,
  projectId: string | null = "loom",
) =>
  mentionChoices({ pages, paths: files }, words, projectId).map((choice) =>
    choice.kind === "page" ? choice.page.title : choice.path,
  );

describe("what “@” offers in a message box", () => {
  test.each([
    [
      "this Project's Pages first, then others', then three files, the nearest to the top",
      "landing",
    ],
    ["whatever the capitals", "LANDING"],
  ])("%s", (_what, words) => {
    expect(offered(words)).toEqual([
      "Landing",
      "Plan for landing",
      "Landing card",
      "landing.png",
      "src/landing.ts",
      "test/landing.test.ts",
    ]);
  });
  test("a slip comes after what is right, among Pages and among files", () => {
    expect(offered("beasn")).toEqual(["Beans"]);
    expect(offered("raedme")).toEqual(["README.md"]);
  });
  test("a file by its path", () => {
    expect(offered("src/land")).toEqual(["src/landing.ts", "src/land/index.ts"]);
  });
  test("before anything is typed, the newest Pages and the files at the top", () => {
    expect(offered("")).toEqual([
      "Plan for landing",
      "Beans",
      "Landing",
      "Landing card",
      "README.md",
      "landing.png",
      "src/landing.ts",
    ]);
  });
  test("across all Projects no Project's Pages come before others'", () => {
    expect(offered("", [], null)).toEqual(["Landing card", "Plan for landing", "Beans", "Landing"]);
  });
  test("nothing for a word that isn't in any name", () => {
    expect(offered("marzipan")).toEqual([]);
    expect(offered("landing", [])).toHaveLength(3);
  });
});
