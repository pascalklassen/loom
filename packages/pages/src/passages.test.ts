// What an agent changes in a text by naming passages of it, without a server.

import { expect, test } from "vitest";
import { docOf, pageMarkdown, readMarkdown } from "./markdown.ts";
import { addAtEnd, PassageError, replacePassages, standsIn } from "./passages.ts";
import { blocksUnder, titledBlocks } from "./titled-blocks.ts";

const text = (markdown: string) => docOf(readMarkdown(markdown));
const markdown = (doc: ReturnType<typeof text>) => pageMarkdown(doc, () => "Link");
const fold = (title: string, ...inside: string[]) =>
  [`<details>\n<summary>${title}</summary>`, ...inside, "</details>"].join("\n\n");
const refusal = (work: () => unknown): PassageError => {
  try {
    work();
  } catch (error) {
    if (error instanceof PassageError) return error;
    throw error;
  }
  throw new Error("It wasn't refused");
};

const garden = [
  "Top",
  fold("Beds", "Beans and peas", "- East\n- West"),
  fold("Tools", "A rake"),
  "End",
].join("\n\n");
const toTabs = [
  { old: "<details>\n<summary>Beds</summary>", new: '<tabs>\n<tab title="Beds">' },
  {
    old: "</details>\n\n<details>\n<summary>Tools</summary>",
    new: '</tab>\n<tab title="Tools">',
  },
  { old: "A rake\n\n</details>", new: "A rake\n\n</tab>\n</tabs>" },
];
const asTabs = [
  "Top",
  '<tabs>\n<tab title="Beds">',
  "Beans and peas",
  "- East\n- West",
  '</tab>\n<tab title="Tools">',
  "A rake",
  "</tab>\n</tabs>",
  "End",
].join("\n\n");

test("folding sections become tabs by their tags alone", () => {
  const known = text(garden);
  const { took, now, known: knows } = replacePassages(known, known, toTabs);
  expect(took).toBe(3);
  expect(markdown(now.after)).toBe(asTabs);
  expect(knows.eq(now.after)).toBe(true);
  expect(now.steps.reduce((doc, step) => step.apply(doc).doc!, known).eq(now.after)).toBe(true);
  expect(now.shown).toHaveLength(1);
});

test("what someone else wrote between the tags meanwhile stays", () => {
  const now = text(garden.replace("Beans and peas", "Beans, peas and leeks"));
  const changed = replacePassages(text(garden), now, toTabs);
  expect(markdown(changed.now.after)).toBe(
    asTabs.replace("Beans and peas", "Beans, peas and leeks"),
  );
  expect(markdown(changed.known)).toBe(asTabs);
});

test("a box goes around blocks that no passage names", () => {
  const known = text("One\n\nTwo\n\nThree\n\nFour");
  const now = text("One\n\nTwo\n\nTheirs\n\nThree\n\nFour");
  const passages = [
    { old: "One", new: "<card>\n\nOne" },
    { old: "Three", new: "Three\n\n</card>" },
  ];
  expect(markdown(replacePassages(known, now, passages).now.after)).toBe(
    "<card>\n\nOne\n\nTwo\n\nTheirs\n\nThree\n\n</card>\n\nFour",
  );
});

test.each([
  ["an opening tag", [toTabs[0]!], "</details>"],
  ["a closing tag", [{ old: "A rake\n\n</details>", new: "A rake" }], "<details>"],
  ["one that ends nothing", [{ old: "Top", new: "Top\n\n</card>" }], "</card>"],
])("%s alone is refused, where it would become words", (_what, passages, tag) => {
  const known = text(garden);
  expect(refusal(() => replacePassages(known, known, passages))).toMatchObject({
    why: "uneven",
    tag,
  });
});

test("tags in code and in words are no tags", () => {
  const known = text("One");
  for (const words of ["`<card>` is a box", "```\n<card>\n```", "Say <card> for a box"]) {
    replacePassages(known, known, [{ old: "One", new: words }]);
    addAtEnd(known, words);
  }
  expect(refusal(() => addAtEnd(known, "<card>\n\nTwo")).tag).toBe("<card>");
});

test("passages apart are changes apart, in the text's order", () => {
  const known = text("One\n\nTwo\n\nThree");
  const { now } = replacePassages(known, known, [
    { old: "Three", new: "3" },
    { old: "One", new: "1" },
  ]);
  expect(markdown(now.after)).toBe("1\n\nTwo\n\n3");
  expect(now.shown.map(({ came }) => came[0]!.content![0]!.text)).toEqual(["1", "3"]);
});

test("a passage that stands there only after the others is left for the next call", () => {
  const known = text("One\n\nTwo Two");
  const first = replacePassages(known, known, [
    { old: "One", new: "First" },
    { old: "First", new: "1st" },
  ]);
  expect(first.took).toBe(1);
  // Two that share words can't be made at once either.
  const shared = replacePassages(known, known, [
    { old: "Two Two", new: "Two" },
    { old: "Two", new: "2" },
  ]);
  expect(shared.took).toBe(1);
});

test("a passage that isn't there says where its words are the closest", () => {
  const known = text("Water the beds in the evening, never at noon");
  const missing = (old: string) =>
    refusal(() => replacePassages(known, known, [{ old, new: "" }])).closest;
  expect(missing("Water the beds in the morning")).toEqual({
    there: "Water the beds in the evening, never at noon",
    asked: "morning",
  });
  expect(missing("Nobody waters in the evening, never at noon")?.asked).toContain("Nobody water");
  expect(missing("Something else")).toBeUndefined();
});

test("words that came since the agent read the text count as changed", () => {
  const passages = [{ old: "Two", new: "2" }];
  const now = text("One\n\nTwo");
  expect(refusal(() => replacePassages(text("One"), now, passages)).why).toBe("changed");
  expect(standsIn(now, "Two")).toBe(true);
  expect(standsIn(now, "Three")).toBe(false);
});

test("a title has under it what the person sees there", () => {
  const doc = text(
    [
      "# 🌱 Garden",
      "Top",
      "## Beds",
      "Beans",
      "### East",
      "Peas",
      "## Tools",
      fold("Rakes", "Two"),
      '<tabs>\n<tab title="Shed">',
      "Locked",
      "</tab>\n</tabs>",
    ].join("\n\n"),
  );
  const all = titledBlocks(doc, () => "");
  expect(all.map(({ title }) => title)).toEqual([
    "🌱 Garden",
    "Beds",
    "East",
    "Tools",
    "Rakes",
    "Shed",
  ]);
  const under = (title: string) =>
    blocksUnder(all, title).map(({ blocks }) => blocks.map((each) => each.textContent));
  expect(under("## beds")).toEqual([["Beds", "Beans", "East", "Peas"]]);
  expect(under("Garden")[0]).toHaveLength(9);
  expect(under("Rakes")).toEqual([["RakesTwo"]]);
  expect(under("Shed")).toEqual([["Locked"]]);
  expect(under("Attic")).toEqual([]);
});
