import type { PageDoc } from "./format.ts";
import { expect, test } from "vitest";
import { readPage } from "./format.ts";
import { glanceAt } from "./glance.ts";

const line = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const picture = (name: string) => ({
  type: "picture",
  attrs: { id: "a".repeat(64), name, size: 10, width: 4, height: 3 },
});
const glance = (...content: object[]) =>
  glanceAt(readPage({ type: "doc", content } as PageDoc), () => "Reading list");

test("a glance has the first picture, wherever it stands, and the words without it", () => {
  const list = {
    type: "bulletList",
    content: [{ type: "listItem", content: [line("Two posts")] }],
  };
  expect(glance(line("Mend it"), list, picture("one.jpg"), picture("two.jpg"))).toEqual({
    picture: { id: "a".repeat(64), name: "one.jpg" },
    words: "Mend it\nTwo posts",
  });
});

test("a glance leaves out empty lines, names what is linked, and is short", () => {
  const linked = {
    type: "paragraph",
    content: [
      { type: "text", text: "See " },
      { type: "pageLink", attrs: { id: "9a000000-0000-4000-8000-0000000000aa" } },
    ],
  };
  expect(glance({ type: "paragraph" }, linked)).toEqual({
    picture: null,
    words: "See Reading list",
  });
  expect(glance(line("a".repeat(5000))).words).toHaveLength(400);
});
