import { pageSchema } from "@loom/pages";
import { expect, test } from "vitest";
import { headingsIn } from "./headings.ts";

const words = (text: string) => ({ content: [{ type: "text", text }] });
const line = (text: string) => ({ type: "paragraph", ...words(text) });
const heading = (level: number, text: string) => ({
  type: "heading",
  attrs: { level },
  ...words(text),
});
const section = (level: number | null, title: string, ...inside: object[]) => ({
  type: "fold",
  content: [{ type: "foldTitle", attrs: { level }, ...words(title) }, ...inside],
});
const column = (...content: object[]) => ({ type: "column", content });
const outlineOf = (...content: object[]) =>
  headingsIn(pageSchema.nodeFromJSON({ type: "doc", content })).map(
    ({ depth, words: said }) => "  ".repeat(depth) + said,
  );

test("headings are in the outline wherever they stand, and one that says nothing isn't", () => {
  expect(
    outlineOf(
      heading(1, "North"),
      line("Peas"),
      heading(2, " "),
      { type: "fold", content: [{ type: "foldTitle", ...words("Later") }, heading(2, "Slope")] },
      { type: "columns", content: [column(heading(3, "Left")), column(line("Right"))] },
    ),
  ).toEqual(["North", "  Slope", "    Left"]);
});

test("a section's title is in the outline when it is as large as a heading", () => {
  expect(
    outlineOf(section(1, "North", heading(2, "Slope")), section(null, "Later", line("Peas"))),
  ).toEqual(["North", "  Slope"]);
});

test("a text without large headings has its largest at the start", () => {
  expect(outlineOf(heading(3, "Small"), heading(2, "Middle"))).toEqual(["  Small", "Middle"]);
});
