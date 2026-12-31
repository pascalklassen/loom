// A card as Markdown: what an agent reads is what it wrote, and a color Loom doesn't have is none.

import type { Node } from "@tiptap/pm/model";
import { expect, test } from "vitest";
import { cardColourOf, isCard } from "./card-block.ts";
import { pageSchema } from "./format.ts";
import { docOf, pageMarkdown, readMarkdown } from "./markdown.ts";

const read = (text: string): Node => docOf(readMarkdown(text));
const written = (doc: Node): string => pageMarkdown(doc, () => "Link");

const cards = `<card>

## Rent

- Due on the first

<columns>
<column>

<card color="blue">

In a card

</card>

</column>
<column>

Beside it

</column>
</columns>

</card>`;

test("a card is read as it is written, with blocks of any kind in it", () => {
  const doc = read(cards);
  expect(written(doc).trim()).toBe(cards);
  const card = doc.firstChild!;
  expect(card.children.map(({ type }) => type.name)).toEqual(["heading", "bulletList", "columns"]);
  expect([isCard(card), cardColourOf(card)]).toEqual([true, null]);
  expect(cardColourOf(card.child(2).firstChild!.firstChild)).toBe("blue");
});

test.each([
  ['<card color="Teal">', "teal"],
  ["<card colour='gray'>", "gray"],
  ['<card color="#ff0000">', null],
  ['<card color="red; position: fixed">', null],
  ["<card>", null],
])("%s is a card of the color %s", (tag, colour) => {
  const card = read(`${tag}\na\n</card>`).firstChild!;
  expect([isCard(card), cardColourOf(card), card.textContent]).toEqual([true, colour, "a"]);
});

test("a text with a card of an unknown color isn't one of Loom's", () => {
  const { nodes } = pageSchema;
  const inside = nodes["paragraph"]!.create();
  expect(() => nodes["card"]!.create({ colour: "red" }, inside).check()).not.toThrow();
  expect(() => nodes["card"]!.create({ colour: "url(x)" }, inside).check()).toThrow(
    "No card has such a color",
  );
});
