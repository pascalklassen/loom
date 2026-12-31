import { docOf, pageMarkdown, readMarkdown } from "@loom/pages/markdown";
import type { Node } from "@tiptap/pm/model";
import { EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";
import { expect, test } from "vitest";
import { turnsInto } from "./block-kinds.ts";
import {
  blockAt,
  blocksOf,
  held,
  heldForList,
  moveBy,
  moveTo,
  landings,
  remove,
  turnInto,
} from "./blocks.ts";

// Lists in a quote or a callout, which are written here as Markdown.

const parsed = (...lines: string[]) => docOf(readMarkdown(lines.join("\n")));
const written = (doc: Node) =>
  pageMarkdown(doc, () => "")
    .split("\n")
    .map((line) => line.trimEnd());

function placeOf(doc: Node, words: string): number {
  let found = -1;
  doc.descendants((node, pos) => {
    if (node.isTextblock && node.textContent === words) found = pos + 1;
  });
  return found;
}

/** Does something with the caret before some words, or from those to others, and says what came of it. */
function after(doc: Node, words: string | [string, string], doIt: (tr: Transaction) => unknown) {
  const [from, to] = [words].flat().map((each) => placeOf(doc, each));
  const { tr } = EditorState.create({
    doc,
    selection: TextSelection.create(doc, from!, to ?? from!),
  });
  doIt(tr);
  tr.doc.check();
  return written(tr.doc);
}
const kind = (id: string) => turnsInto.find((each) => each.id === id)!;
const turn = (id: string) => (tr: Transaction) => turnInto(tr, held(tr)!, kind(id));
const listOf = (id: string) => (tr: Transaction) => turnInto(tr, heldForList(tr)!, kind(id));
const move = (by: -1 | 1) => (tr: Transaction) => moveBy(tr, held(tr)!, by);

const callout = parsed(
  "Before",
  "",
  "> 💡 Bring",
  ">",
  "> - Seeds",
  "> - Twine",
  ">",
  "> Water",
  "",
  "After",
);

test("a line is its callout's, and an item in it a block of its own", () => {
  const at = (words: string) => callout.nodeAt(blockAt(callout, placeOf(callout, words))!)!;
  expect(["Bring", "Seeds", "Water"].map((words) => at(words).type.name)).toEqual([
    "callout",
    "listItem",
    "callout",
  ]);
  const all = blocksOf(callout).map((pos) => callout.nodeAt(pos)!.type.name);
  expect(all).toEqual(["paragraph", "callout", "listItem", "listItem", "paragraph"]);
  // From a line to an item it is all of the callout.
  after(callout, ["Bring", "Seeds"], (tr) => {
    expect(tr.doc.nodeAt(held(tr)!.from)!.type.name).toBe("callout");
  });
});

test("lines in a callout become a list in there, and text again", () => {
  const lines = parsed("> 💡 Seeds", ">", "> Twine", ">", "> Water");
  const listed = ["> 💡 Seeds", ">", "> - [ ] Twine", "> - [ ] Water"];
  expect(after(lines, ["Twine", "Water"], listOf("checklist"))).toEqual(listed);
  expect(after(parsed(...listed), "Twine", turn("text"))).toEqual([
    "> 💡 Seeds",
    ">",
    "> Twine",
    ">",
    "> - [ ] Water",
  ]);
  // Elsewhere it is the block.
  expect(after(parsed("Seeds"), "Seeds", listOf("bullets"))).toEqual(["- Seeds"]);
});

test("a callout is split around what it can't hold", () => {
  expect(after(callout, "Seeds", turn("heading-1"))).toEqual([
    "Before",
    "",
    "> 💡 Bring",
    "",
    "# Seeds",
    "",
    "> 💡",
    ">",
    "> - Twine",
    ">",
    "> Water",
    "",
    "After",
  ]);
  const nested = parsed("> 💡 Bring", ">", "> - Seeds", ">   - Beans", ">   - Peas");
  expect(after(nested, "Beans", turn("code"))).toEqual([
    "> 💡 Bring",
    ">",
    "> - Seeds",
    "",
    "```",
    "Beans",
    "```",
    "",
    "> 💡",
    ">",
    "> - Peas",
  ]);
});

test("all of a callout becomes another kind, with its lists in a quote", () => {
  const small = parsed("> 💡 Bring", ">", "> - Seeds", ">   - Beans", "> - Twine");
  expect(after(small, "Bring", turn("quote"))).toEqual([
    "> Bring",
    ">",
    "> - Seeds",
    ">   - Beans",
    "> - Twine",
  ]);
  expect(after(small, "Bring", turn("checklist"))).toEqual([
    "- [ ] Bring",
    "- [ ] Seeds",
    "  - Beans",
    "- [ ] Twine",
  ]);
  // Items by themselves are its lines.
  const items = parsed("- Seeds", "- Twine");
  expect(after(items, ["Seeds", "Twine"], turn("quote"))).toEqual(["> Seeds", ">", "> Twine"]);
});

test("an item goes out of a callout at its edge, and one that was all there was leaves a line", () => {
  const only = parsed("Before", "", "> 💡", ">", "> - Seeds", "", "After");
  expect(after(only, "Seeds", move(-1))).toEqual([
    "Before",
    "",
    "- Seeds",
    "",
    "> 💡",
    "",
    "After",
  ]);
  expect(after(only, "Seeds", move(1))).toEqual(["Before", "", "> 💡", "", "- Seeds", "", "After"]);
  expect(after(only, "Seeds", (tr) => remove(tr, held(tr)!))).toEqual([
    "Before",
    "",
    "> 💡",
    "",
    "After",
  ]);
  expect(after(callout, "Seeds", move(1)).slice(4, 6)).toEqual(["> - Twine", "> - Seeds"]);
  // Past the lines around its list first.
  expect(after(callout, "Seeds", move(-1)).slice(2, 7)).toEqual([
    "> 💡",
    ">",
    "> - Seeds",
    ">",
    "> Bring",
  ]);
});

/** Lets the item go in the first list of bullets. */
function drop(tr: Transaction): void {
  const item = held(tr)!;
  const places = landings(tr.doc, item);
  expect(places).toContain(blockAt(tr.doc, placeOf(tr.doc, "Seeds")));
  moveTo(
    tr,
    item,
    places.find((at) => tr.doc.resolve(at).parent.type.name === "bulletList")!,
  );
}

test("an item can be let go in a list like its own in a callout", () => {
  const doc = parsed("> 💡 Bring", ">", "> - Seeds", "", "- Twine");
  expect(after(doc, "Twine", drop)).toEqual(["> 💡 Bring", ">", "> - Twine", "> - Seeds"]);
});
