// What was typed before a new format goes into a Page that has it by now. (The rest
// is tested over the wire: apps/server/src/pages/unsent-wire.test.ts.)

import { Transform } from "@tiptap/pm/transform";
import { expect, test } from "vitest";
import { pageSchema, pageText, readPage, type PageDoc, type PageMigration } from "./format.ts";
import type { NameOf } from "./links.ts";
import { changesToName, stepsOnto, wordsToCopy, type Unsent } from "./unsent.ts";

const docOf = (...lines: string[]): PageDoc => ({
  type: "doc",
  content: lines.map((text) => ({
    type: "paragraph",
    ...(text ? { content: [{ type: "text", text }] } : {}),
  })),
});

const nameOf: NameOf = (to) => ("id" in to && to.id === beans ? "Beans" : "Deleted Page");
const beans = "9a000000-0000-4000-8000-000000000001";

/** Say format 2 has a line on top of every text. */
const addTop: PageMigration = (doc) => ({
  ...doc,
  content: [...docOf("Top").content!, ...(doc.content ?? [])],
});

test("typed in an older format, beside what others wrote before and after the new one", () => {
  const typed = {
    version: 4,
    before: docOf("Bread, milk", "Eggs"),
    // Steps of that format, which this one can't read.
    steps: [{ stepType: "unheard-of" }],
    after: docOf("Bread, fresh milk", "Eggs", "Salt"),
  };
  const now = readPage(docOf("Top", "Buy: Bread, milk", "Ten Eggs"));
  const steps = stepsOnto(now, typed, null, 1, [addTop]);
  const doc = steps.reduce((each, step) => step.apply(each).doc!, now);
  expect(pageText(doc, nameOf)).toBe("Top\nBuy: Bread, fresh milk\nTen Eggs\nSalt");
  expect(wordsToCopy({ text: typed }, nameOf)).toBe("Bread, fresh milk\nEggs\nSalt");
});

test("a link to a Page is copied as the name it shows, also from a text no build here can read", () => {
  const link = { type: "pageLink", attrs: { id: beans } };
  const content = [{ type: "text", text: "See " }, link];
  const after = (...more: object[]): PageDoc => ({
    type: "doc",
    content: [...docOf("Beds").content!, { type: "paragraph", content }, ...more],
  });
  const linked = { type: "paragraph", content: [link] };
  const typed = {
    version: 1,
    before: docOf("Beds"),
    steps: [
      {
        stepType: "replace",
        from: 6,
        to: 6,
        slice: { content: [{ type: "paragraph", content }, linked] },
      },
    ],
    after: after(linked),
  };
  expect(wordsToCopy({ text: typed }, nameOf)).toBe("See Beans\nBeans");
  const unheardOf = { ...typed, after: after(linked, { type: "unheard-of" }) };
  expect(wordsToCopy({ text: unheardOf }, nameOf)).toBe("Beds\nSee Beans\nBeans");
});

const picture = (name: string, caption = "") => ({
  type: "picture",
  attrs: { id: "0a".repeat(32), name, size: 3, width: 4, height: 3, shown: "full", caption },
});
const file = { type: "file", attrs: { id: "0b".repeat(32), name: "order.pdf", size: 3 } };
const having = (...content: object[]) => ({ type: "doc", content }) as PageDoc;
const one = (text: string) => docOf(text).content![0]!;
/** The text once this was done to it. */
function done(before: PageDoc, does: (tr: Transform) => unknown): Unsent["text"] {
  const tr = new Transform(readPage(before));
  does(tr);
  const steps = tr.steps.map((step) => step.toJSON() as { stepType: string });
  return { version: 1, before, after: tr.doc.toJSON() as PageDoc, steps };
}
const node = (block: object) => pageSchema.nodeFromJSON(block);

test.each<[string, Partial<Unsent>, ReturnType<typeof changesToName>]>([
  ["nothing", {}, []],
  ["an icon", { icon: "🌷" }, [{ is: "icon", icon: "🌷" }]],
  ["no icon", { icon: null }, [{ is: "icon", icon: null }]],
  [
    "a picture and a file",
    { text: done(docOf("Beds"), (tr) => tr.insert(6, [node(picture("beans.jpg")), node(file)])) },
    [
      { is: "picture", name: "beans.jpg" },
      { is: "file", name: "order.pdf" },
    ],
  ],
  [
    "a deletion",
    { text: done(docOf("Beds", "Beans"), (tr) => tr.delete(6, 13)) },
    [{ is: "deletion" }],
  ],
  ["no title any more", { title: " " }, [{ is: "deletion" }]],
  [
    "another look",
    { text: done(docOf("Beds"), (tr) => tr.setBlockType(1, 1, pageSchema.nodes["heading"]!)) },
    [{ is: "other" }],
  ],
  [
    "what this build can't read",
    { text: { version: 1, before: having({ type: "unheard-of" }), steps: [], after: docOf("") } },
    [{ is: "other" }],
  ],
  // The text is as it was: there is nothing to say.
  [
    "typed and deleted again",
    { text: done(docOf("Beds"), (tr) => tr.insert(1, pageSchema.text("x")).delete(1, 2)) },
    [],
  ],
  ["an empty line", { text: done(docOf("Beds"), (tr) => tr.split(5)) }, []],
])("%s is named, as it has no words to copy", (_, unsent, named) => {
  expect(changesToName({ format: 1, client: "a", called: "Beds", ...unsent })).toEqual(named);
});

test("beside words to copy only what isn't among them is named", () => {
  const text = done(docOf("Beds", "Beans"), (tr) =>
    tr.replaceWith(6, 13, node(picture("beans.jpg"))).insert(5, pageSchema.text(" in March")),
  );
  const unsent = { format: 1, client: "a", called: "Beds", text };
  expect(changesToName(unsent)).toEqual([{ is: "picture", name: "beans.jpg" }]);
  expect(wordsToCopy(unsent, nameOf)).toBe("Beds in March");
});

test("a caption is words to copy", () => {
  const before = having(one("Beds"), picture("beans.jpg", "Beans"));
  const text = done(before, (tr) => tr.setNodeAttribute(6, "caption", "Beans in July"));
  const unsent = { text };
  expect(wordsToCopy(unsent, nameOf)).toBe("Beans in July");
  expect(changesToName({ format: 1, client: "a", called: "Beds", ...unsent })).toEqual([]);
});

/** A Page's text of lines and pictures, and what is in it, to compare. */
const mixed = (...blocks: (string | object)[]): PageDoc =>
  ({
    type: "doc",
    content: blocks.flatMap((block) => (typeof block === "string" ? docOf(block).content! : block)),
  }) as PageDoc;
const inIt = (doc: ReturnType<typeof readPage>) =>
  doc.children.map(({ attrs, textContent }) => attrs["caption"] ?? textContent);

test("a picture put in where someone deleted the lines around it comes back, once", () => {
  const before = mixed("Bread", "Eggs");
  const was = readPage(before);
  const between = was.child(0).nodeSize;
  const put = readPage(mixed(picture("loaf.jpg", "Loaf"))).firstChild!;
  const ours = new Transform(was).insert(between, put);
  const typed = {
    version: 1,
    before,
    steps: ours.steps.map((step) => step.toJSON() as { stepType: string }),
    after: ours.doc.toJSON() as PageDoc,
  };
  const into = (...blocks: (string | object)[]) => {
    const now = readPage(mixed(...blocks));
    const theirs = new Transform(was).replaceWith(0, was.content.size, now.content);
    const edit = { type: "steps", steps: theirs.steps.map((step) => step.toJSON() as object) };
    return [[{ edit }], null].map((changes) => {
      const steps = stepsOnto(now, typed, changes as Parameters<typeof stepsOnto>[2]);
      return inIt(steps.reduce((each, step) => step.apply(each).doc!, now)).toSorted();
    });
  };
  expect(into("Butter")).toEqual([
    ["Butter", "Loaf"],
    ["Butter", "Loaf"],
  ]);
  // They have the same one in there by now.
  expect(into("Butter", picture("loaf.jpg", "Theirs"))[0]).toEqual(["Butter", "Theirs"]);
});
