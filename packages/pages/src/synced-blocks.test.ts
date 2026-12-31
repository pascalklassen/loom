import { Fragment, type Node } from "@tiptap/pm/model";
import { Transform } from "@tiptap/pm/transform";
import { describe, expect, test } from "vitest";
import { pageSchema, readPage } from "./format.ts";
import { docOf, pageMarkdown, readMarkdown } from "./markdown.ts";
import { evened, syncedIn } from "./synced-blocks.ts";

const [one, two] = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];

const line = (words: string) => ({
  type: "paragraph",
  content: words === "" ? [] : [{ type: "text", text: words }],
});
type Block = { type: string; [more: string]: unknown };
const synced = (id: string, ...blocks: (string | Block)[]): Block => ({
  type: "synced",
  attrs: { id },
  content: blocks.map((each) => (typeof each === "string" ? line(each) : each)),
});
const text = (...blocks: (string | Block)[]): Node =>
  readPage({
    type: "doc",
    content: blocks.map((each) => (typeof each === "string" ? line(each) : each)),
  });
const holds = (...lines: string[]) => Fragment.from(text(...lines).content);

/** What a change makes of it, with what another Page has. */
function change(before: Node | null, make: (tr: Transform) => void, there?: Fragment) {
  const tr = new Transform(before ?? text(""));
  make(tr);
  const steps = before ? tr.steps : [];
  const { text: after, written } = evened({ before, steps, after: tr.doc }, () => there ?? null);
  after.check();
  return {
    after,
    written: [...written].map(([id, all]) => [id, all.textBetween(0, all.size, "|")]),
  };
}
const wordsAt = (doc: Node, words: string): number => {
  let found = -1;
  doc.descendants((node, pos) => {
    const at = node.isText ? node.text!.indexOf(words) : -1;
    if (at !== -1 && found === -1) found = pos + at;
  });
  return found;
};
const all = (doc: Node, to: Node) => (tr: Transform) =>
  tr.replaceWith(0, doc.content.size, to.content);

describe("a change to a text with synced blocks", () => {
  test("says what was written in one, and nothing of what is around it", () => {
    const before = text("Over", synced(one, "Beans"), "Under");
    const typed = change(before, (tr) =>
      tr.insert(wordsAt(before, "Beans") + 5, pageSchema.text("!")),
    );
    expect(typed.written).toEqual([[one, "Beans!"]]);
    expect(change(before, (tr) => tr.insert(1, pageSchema.text("x"))).written).toEqual([]);
    expect(change(before, all(before, text("Over"))).written).toEqual([]);
  });

  test("goes to each place it stands in the same text", () => {
    const before = text(
      synced(one, "Beans"),
      "And",
      { type: "blockquote", content: [line("q")] },
      synced(one, "Beans"),
    );
    const { after, written } = change(before, (tr) =>
      tr.insert(wordsAt(before, "Beans"), pageSchema.text("Two ")),
    );
    expect(written).toEqual([[one, "Two Beans"]]);
    expect(
      syncedIn(after)
        .get(one)!
        .map((each) => each.textBetween(0, each.size)),
    ).toEqual(["Two Beans", "Two Beans"]);
  });

  test("brings one in with what it says elsewhere by now", () => {
    const before = text("Over");
    const { after, written } = change(
      before,
      all(before, text("Over", synced(one, "Old"))),
      holds("New", "words"),
    );
    expect(after.eq(text("Over", synced(one, "New", "words")))).toBe(true);
    expect(written).toEqual([]);
  });

  test("keeps what was written in one that was just brought in, beside what it says elsewhere", () => {
    const before = text("Over");
    const { after, written } = change(
      before,
      (tr) => {
        all(before, text("Over", synced(one, "Beans and peas")))(tr);
        tr.insert(wordsAt(tr.doc, "peas") + 4, pageSchema.text(" too"));
      },
      holds("Green Beans and peas"),
    );
    expect(after.eq(text("Over", synced(one, "Green Beans and peas too")))).toBe(true);
    expect(written).toEqual([[one, "Green Beans and peas too"]]);
  });

  test("doesn't take an old copy put beside it for something written", () => {
    const before = text(synced(one, "Beans"));
    const { after, written } = change(before, (tr) =>
      tr.insert(tr.doc.content.size, text(synced(one, "Old")).firstChild!),
    );
    expect(after.eq(text(synced(one, "Beans"), synced(one, "Beans")))).toBe(true);
    expect(written).toEqual([]);
  });

  test("takes one out of another, also out of itself", () => {
    const before = text(synced(one, "Beans"));
    const { after } = change(
      before,
      all(
        before,
        text(
          synced(one, "Beans", {
            type: "columns",
            content: [
              { type: "column", content: [synced(one, "Beans")] },
              { type: "column", content: [synced(two, "Peas")] },
            ],
          }),
        ),
      ),
    );
    expect(syncedIn(after).size).toBe(1);
    expect(after.textBetween(0, after.content.size, "|")).toBe("Beans|Beans|Peas");
  });
});

test("one is read as Markdown as it is written, and without an id it is only its blocks", () => {
  const written = `Over\n\n<synced id="${one}">\n\n## Beans\n\n- a\n- b\n\n</synced>\n\nUnder`;
  const doc = docOf(readMarkdown(written));
  expect([...syncedIn(doc).keys()]).toEqual([one]);
  expect(pageMarkdown(doc, () => "Link")).toBe(written);
  expect(syncedIn(docOf(readMarkdown(`<synced id="x">\n\nBeans\n\n</synced>`))).size).toBe(0);
});
