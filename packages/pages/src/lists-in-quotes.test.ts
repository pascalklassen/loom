import { expect, test } from "vitest";
import { docOf, pageMarkdown, readMarkdown } from "./markdown.ts";
import { pageSchema } from "./format.ts";
import type { Node } from "@tiptap/pm/model";

const inShort = (node: Node): string =>
  node.isTextblock
    ? node.textContent || "_"
    : `${node.type.name}(${node.children.map(inShort).join(" ")})`;
const read = (text: string) => readMarkdown(text).map(inShort).join(" ");

test.each([
  ["a quote", "> Bring:\n>\n> - Seeds\n>   - Beans\n> - Twine\n>\n> And water."],
  ["a quote that starts with one", "> - Seeds\n> - Twine"],
  ["a callout", "> 💡 Bring:\n>\n> - [ ] Seeds\n> - [x] Twine\n>\n> 1. Dig\n> 2. Sow"],
  ["a callout that starts with one", "> 💡\n>\n> - [ ] Seeds\n> - [x] Twine"],
  ["a callout with an empty line before one", "> 💡 &nbsp;\n>\n> - Seeds"],
  ["a quote in an item", "- Bring:\n  > Seeds\n  >\n  > - Beans"],
])("lists in %s are read as they are written", (_, text) => {
  const doc = docOf(readMarkdown(text));
  doc.check();
  expect(inShort(doc)).toMatch(/(blockquote|callout)\(.*(List)\(/);
  expect(pageMarkdown(doc, () => "")).toBe(text);
  expect(docOf(readMarkdown(pageMarkdown(doc, () => ""))).eq(doc)).toBe(true);
});

test("a callout's lines and lists stand in it in their order", () => {
  expect(read("> 💡 Bring:\n>\n> - [ ] Seeds\n>\n> And water.")).toBe(
    "callout(Bring: taskList(taskItem(Seeds)) And water.)",
  );
  expect(read("> 💡\n>\n> - Seeds")).toBe("callout(bulletList(listItem(Seeds)))");
  expect(read("> 💡")).toBe("callout(_)");
  // An empty line over the list is one, and over another line too.
  expect(read("> 💡 &nbsp;\n>\n> - Seeds")).toBe("callout(_ bulletList(listItem(Seeds)))");
  expect(read("> 💡\n>\n> Seeds")).toBe("callout(_ Seeds)");
});

test("what is neither a line nor a list becomes lines in a quote, and the lists beside it stay", () => {
  expect(read("> # Bring\n>\n> - Seeds\n>\n> ```\n> one\n> two\n> ```")).toBe(
    "blockquote(Bring bulletList(listItem(Seeds)) one two)",
  );
  expect(read("| a |\n| --- |\n| - b |")).toContain("tableCell(- b)");
});

test("a text from before is read as it was", () => {
  const { nodes } = pageSchema;
  const line = nodes["paragraph"]!.create(null, pageSchema.text("Sow thin"));
  for (const name of ["blockquote", "callout"]) {
    expect(() => nodes[name]!.create(null, [line, line]).check()).not.toThrow();
    expect(nodes[name]!.createAndFill()!.childCount).toBe(1);
  }
});
