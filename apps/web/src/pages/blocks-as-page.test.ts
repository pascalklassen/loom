import { pageSchema } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
import { expect, test } from "vitest";
import { asPage } from "./blocks-as-page.ts";
import { leaveInPlace, nodesOf } from "./blocks.ts";

const { nodes, marks } = pageSchema;
const words = (text: string) => (text ? pageSchema.text(text) : null);
const line = (text: string) => nodes["paragraph"]!.create(null, words(text));
const heading = (text: string) => nodes["heading"]!.create({ level: 2 }, words(text));
const code = (text: string) => nodes["codeBlock"]!.create(null, words(text));
const quote = (...lines: string[]) => nodes["blockquote"]!.create(null, lines.map(line));
const fold = (title: string, ...inside: Node[]) =>
  nodes["fold"]!.create(null, [nodes["foldTitle"]!.create(null, words(title)), ...inside]);
const item = (text: string, ...inside: Node[]) =>
  nodes["listItem"]!.create(null, [line(text), ...inside]);
const bullets = (...items: Node[]) => nodes["bulletList"]!.create(null, items);
const box = (text: string, checked: boolean) => nodes["taskItem"]!.create({ checked }, line(text));
const divider = nodes["horizontalRule"]!.create();

/** The title, and each block of the text: its kind and its words. */
function page(...blocks: Node[]) {
  const { title, text } = asPage(blocks);
  nodes["doc"]!.create(null, text).check();
  return [title, ...text.map(({ type, textContent }) => `${type.name} ${textContent}`.trim())];
}

test("the first line is the title, and what is left the text", () => {
  expect(page(heading("Beans"), line("Two rows"), divider)).toEqual([
    "Beans",
    "paragraph Two rows",
    "horizontalRule",
  ]);
  expect(page(line("Beans"))).toEqual(["Beans", "paragraph"]);
  expect(page(fold("Beans", line("Two rows")))).toEqual(["Beans", "paragraph Two rows"]);
  expect(page(quote("Beans", "Two rows"))).toEqual(["Beans", "blockquote Two rows"]);
  expect(page(bullets(item("Beans", bullets(item("Two rows"))), item("Peas")))).toEqual([
    "Beans",
    "bulletList Two rows",
    "bulletList Peas",
  ]);
  // Nothing is written in the first.
  expect(page(line(""), heading("Beans"))).toEqual(["Beans", "paragraph"]);
});

test("a line that no title can hold stays in the text, and its first words are the title", () => {
  const long = "Beans need something to climb, so they stand behind the peas. ".repeat(5).trim();
  expect(page(line(long))).toEqual([
    "Beans need something to climb, so they stand behind the…",
    `paragraph ${long}`,
  ]);
  const link = marks["link"]!.create({ href: "https://example.com/" });
  const linked = nodes["paragraph"]!.create(null, pageSchema.text("Seeds", [link]));
  expect(page(linked)).toEqual(["Seeds", "paragraph Seeds"]);
  const bold = nodes["paragraph"]!.create(
    null,
    pageSchema.text("Seeds", [marks["bold"]!.create()]),
  );
  expect(page(bold)).toEqual(["Seeds", "paragraph"]);
});

test("what has no line at the start gives no title", () => {
  expect(page(code("const a = 1;"), line("Beans"))).toEqual([
    "",
    "codeBlock const a = 1;",
    "paragraph Beans",
  ]);
  expect(page(divider)).toEqual(["", "horizontalRule"]);
});

test("one line takes the place of the blocks, and in a list one item", () => {
  const doc = nodes["doc"]!.create(null, [
    line("Before"),
    nodes["taskList"]!.create(null, [box("Seeds", true), box("Rake", false), box("Twine", false)]),
  ]);
  const { tr } = EditorState.create({ doc });
  const list = line("Before").nodeSize + 1;
  const held = { from: list, to: list + box("Seeds", true).nodeSize + box("Rake", true).nodeSize };
  expect(nodesOf(doc, held).map(({ type, childCount }) => [type.name, childCount])).toEqual([
    ["taskList", 2],
  ]);
  leaveInPlace(tr, held, pageSchema.text("Shopping"));
  tr.doc.check();
  const items = tr.doc.lastChild!.children;
  expect(items.map(({ textContent, attrs }) => [textContent, attrs["checked"]])).toEqual([
    ["Shopping", true],
    ["Twine", false],
  ]);
});
