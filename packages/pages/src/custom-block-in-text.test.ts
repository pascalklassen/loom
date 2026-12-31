// A Custom block in a text as whoever changes it meets it, and as Markdown says it.

import { expect, test } from "vitest";
import { customBlocksIn } from "./custom-block-in-text.ts";
import { docOf, pageMarkdown, readMarkdown, type ViewWords } from "./markdown.ts";
import { pageSchema, readPage } from "./format.ts";
import { stepsBetween } from "./steps-between.ts";
import { takenBack } from "./taken-back.ts";
import { markdownFile, writtenOut } from "./written-out.ts";

const [timer, wheel] = ["a", "b"].map(
  (letter) => `${letter.repeat(8)}-0000-4000-8000-000000000000`,
) as [string, string];
const page = (...blocks: string[]) =>
  pageSchema.node("doc", null, [
    pageSchema.node("paragraph", null, pageSchema.text("Plan")),
    ...blocks.map((block) => pageSchema.node("customBlock", { block })),
  ]);

test("another block takes the place of the first, and Undo names the one it left", () => {
  const [before, after] = [page(timer), page(wheel)];
  const now = stepsBetween(before, after).reduce((doc, step) => step.apply(doc).doc!, before);
  expect(customBlocksIn(now)).toEqual([{ block: wheel }]);
  const { steps } = takenBack(before, [{ ours: true, after }], () => "Timer");
  const back = steps.reduce((doc, step) => step.apply(doc).doc!, after);
  expect(customBlocksIn(back)).toEqual([{ block: timer }]);
});

test("Markdown says its address, and reads it back", () => {
  const text = pageMarkdown(page(timer), () => "");
  expect(text).toBe(`Plan\n\n\`\`\`custom-block\nblock: /pages/${timer}\n\`\`\``);
  const words = { readBlock: (lines: string) => ({ block: lines.replace("block: /pages/", "") }) };
  expect(docOf(readMarkdown(text, words as ViewWords)).eq(page(timer))).toBe(true);
});

const link = () => ({ text: "Timer", address: "Timer.md" });
test("a file without Loom gets a link to the block's own", () => {
  const written = writtenOut(page(timer), { link, attachment: () => null, view: () => [] });
  expect(markdownFile(written)).toBe("Plan\n\n[Timer](Timer.md)\n");
});

const withIt = (attrs: object) => () =>
  readPage({ type: "doc", content: [{ type: "customBlock", attrs }] });
test("one without a Page is refused", () => {
  expect(withIt({ block: timer })).not.toThrow();
  expect(withIt({ block: "Timer" })).toThrow(/Custom block/);
  expect(withIt({})).toThrow(/block/i);
});
