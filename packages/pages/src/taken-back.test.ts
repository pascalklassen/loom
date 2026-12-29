// Undo of what Claude wrote, in a text the person writes in too: what the text
// said, then what it said after each of them wrote ("C" for Claude, "P" for
// whoever else), and out what it says once Claude's part is taken back, with
// what was left alone. The lines are those of marked-changes.test.ts.

import type { Node } from "@tiptap/pm/model";
import { expect, test } from "vitest";
import { pageSchema } from "./format.ts";
import { docOf, pageMarkdown, readMarkdown } from "./markdown.ts";
import { takenBack } from "./taken-back.ts";

const { nodes } = pageSchema;
const line = (words: string) =>
  nodes["paragraph"]!.create(null, words ? pageSchema.text(words) : null);
/** A line each: "* " an item of a list, "[ ] " and "[x] " of a checklist. */
function page(lines: readonly string[]): Node {
  const blocks: Node[] = [];
  const intoList = (name: string, item: Node) => {
    const last = blocks.at(-1);
    if (last?.type.name === name) {
      blocks[blocks.length - 1] = last.copy(last.content.addToEnd(item));
    } else blocks.push(nodes[name]!.create(null, item));
  };
  for (const each of lines) {
    const checked = each.startsWith("[x] ");
    if (each.startsWith("* ")) {
      intoList("bulletList", nodes["listItem"]!.create(null, line(each.slice(2))));
    } else if (checked || each.startsWith("[ ] ")) {
      intoList("taskList", nodes["taskItem"]!.create({ checked }, line(each.slice(4))));
    } else blocks.push(line(each));
  }
  return nodes["doc"]!.create(null, blocks);
}
function linesOf(doc: Node): string[] {
  return doc.children.flatMap((block) => {
    if (block.isTextblock) return [block.textContent];
    return block.children.map((item) => {
      const { checked } = item.attrs;
      const sign = checked === undefined ? "* " : checked ? "[x] " : "[ ] ";
      return sign + item.textContent;
    });
  });
}

type Runs = [who: "C" | "P", ...lines: string[]][];
function undo(start: string[], ...runs: Runs) {
  const after = runs.map(([who, ...lines]) => ({ ours: who === "C", after: page(lines) }));
  const { steps, left } = takenBack(page(start), after);
  let doc = after.at(-1)?.after ?? page(start);
  for (const step of steps) doc = step.apply(doc).doc!;
  doc.check();
  return left.length > 0 ? { says: linesOf(doc), left } : linesOf(doc);
}

const soup = "Simmer the broth for an hour with the lid on";
const longer = "Simmer the broth for two hours, lid on";

test("what nobody touched since goes back to what it was", () => {
  expect(undo([soup], ["C", longer])).toEqual([soup]);
  expect(undo(["One", "Two"], ["C", "One", "New", "Two", "Newer"])).toEqual(["One", "Two"]);
  expect(undo(["One", "Two", "Three"], ["C", "One", "Three"])).toEqual(["One", "Two", "Three"]);
  expect(undo([""], ["C", "* One", "* Two"])).toEqual([""]);
  expect(undo(["* One", "* Two"], ["C", "* One", "* More", "* Two"])).toEqual(["* One", "* Two"]);
  expect(undo(["[ ] Sow"], ["C", "[x] Sow"])).toEqual(["[ ] Sow"]);
  // In several goes, some of them over an earlier one.
  expect(undo(["One"], ["C", "Two"], ["C", "Two", "Four"], ["C", "Three", "Four"])).toEqual([
    "One",
  ]);
});

test("what others wrote beside Claude's words stays", () => {
  expect(
    undo([soup], ["C", longer], ["P", "Simmer the broth gently for two hours, lid on, please"]),
  ).toEqual(["Simmer the broth gently for an hour with the lid on, please"]);
  expect(undo(["One"], ["C", "One", "New"], ["P", "Zero", "One", "New", "Mine"])).toEqual([
    "Zero",
    "One",
    "Mine",
  ]);
  expect(undo(["Salt."], ["C", "Salt. Pepper."], ["P", "Salt. Pepper. Thyme."])).toEqual([
    "Salt. Thyme.",
  ]);
  // Where Claude deleted something, too.
  expect(
    undo(["One", "Two", "Three"], ["C", "One", "Three"], ["P", "One", "Mine", "Three"]),
  ).toEqual(["One", "Two", "Mine", "Three"]);
  expect(undo(["A big old house"], ["C", "A house"], ["P", "A house here"])).toEqual([
    "A big old house here",
  ]);
  // Between two goes of the turn.
  expect(
    undo(
      ["Apple", "Pear"],
      ["C", "Quince", "Pear"],
      ["P", "Quince tree", "Pear"],
      ["C", "Quince tree", "Plum"],
    ),
  ).toEqual(["Apple tree", "Pear"]);
});

test("Claude's words that were rewritten stay as they are, and are named", () => {
  expect(undo([soup], ["C", longer], ["P", "Simmer the broth for three hours, lid on"])).toEqual({
    says: ["Simmer the broth for three hours, lid on"],
    left: ["Simmer the broth for three hours, lid on"],
  });
  // A letter more is another word.
  expect(undo(["Apple"], ["C", "Quince"], ["P", "Quinces"])).toEqual({
    says: ["Quinces"],
    left: ["Quinces"],
  });
  // Another sentence is another place.
  expect(
    undo(
      ["Sow in May. Water daily."],
      ["C", "Sow in June. Water weekly."],
      ["P", "Sow in July. Water weekly."],
    ),
  ).toEqual({ says: ["Sow in July. Water daily."], left: ["Sow in July."] });
  // So is another block, of several that came at once.
  expect(
    undo(
      ["One"],
      ["C", "One", "Sow the beans", "Dig", "Water"],
      ["P", "One", "Sow the beans", "Dig deep", "Water"],
    ),
  ).toEqual({ says: ["One", "Dig deep"], left: ["Dig deep"] });
  expect(
    undo(["One"], ["C", "One", "[ ] Dig", "[ ] Sow"], ["P", "One", "[x] Dig", "[ ] Sow"]),
  ).toEqual({ says: ["One", "[x] Dig"], left: ["Dig"] });
  // Deleted, where Claude's words stood in place of others.
  expect(undo(["Apple", "Pear"], ["C", "Quince", "Pear"], ["P", "Pear"])).toEqual({
    says: ["Pear"],
    left: ["Quince"],
  });
});

test("words the person rewrote come back when Claude wrote over them", () => {
  expect(
    undo(
      ["Apple", "Pear"],
      ["C", "Quince", "Pear"],
      ["P", "Red cherry", "Pear"],
      ["C", "Damson", "Pear"],
    ),
  ).toEqual({ says: ["Red cherry", "Pear"], left: ["Red cherry"] });
});

test("nothing is left alone where nothing of Claude's is left", () => {
  expect(undo(["One"], ["C", "One", "New"], ["P", "One"])).toEqual(["One"]);
  expect(undo(["Apple"], ["C", "Quince"], ["P", "Apple"])).toEqual(["Apple"]);
  expect(undo(["A house"], ["C", "A big house"], ["P", "A house"])).toEqual(["A house"]);
  expect(undo(["* A"], ["C", "* A", "* B", "* C", "* D"], ["P", "* A", "* B", "* D"])).toEqual([
    "* A",
  ]);
  // All around it was deleted: its list goes along, and one line stays.
  expect(undo(["* A"], ["C", "* A", "* B"], ["P", "* B"])).toEqual([""]);
});

test("a later turn's words are left alone, until that is undone too", () => {
  const later: Runs = [
    ["C", "Quince", "Pear"],
    ["P", "Cherry", "Pear"],
  ];
  expect(undo(["Apple", "Pear"], ...later)).toEqual({
    says: ["Cherry", "Pear"],
    left: ["Cherry"],
  });
  expect(undo(["Apple", "Pear"], ...later, ["P", "Quince", "Pear"])).toEqual(["Apple", "Pear"]);
});

test("undone and done again, it can be undone again", () => {
  expect(
    undo(
      ["Apple", "Pear"],
      ["C", "Quince", "Pear", "New"],
      ["P", "Quince", "Pears", "New"],
      ["C", "Apple", "Pears"],
      ["P", "Apple", "Pears", "Mine"],
      ["C", "Quince", "Pears", "New", "Mine"],
    ),
  ).toEqual(["Apple", "Pears", "Mine"]);
});

test("a block the person moved elsewhere is left there, and named", () => {
  expect(
    undo(["One", "Two"], ["C", "One", "Two", "New words"], ["P", "New words", "One", "Two"]),
  ).toEqual({ says: ["New words", "One", "Two"], left: ["New words"] });
});

const written = (text: string) => docOf(readMarkdown(text));

/** The same, with each text as Markdown. */
const undone = (start: string, claude: string, others?: string) => {
  const runs = [{ ours: true, after: written(claude) }];
  if (others !== undefined) runs.push({ ours: false, after: written(others) });
  const { steps, left } = takenBack(written(start), runs);
  let doc = runs.at(-1)!.after;
  for (const step of steps) doc = step.apply(doc).doc!;
  doc.check();
  return { says: pageMarkdown(doc, () => "Tides").trim(), left };
};

const tides = "[Tides](/pages/00000000-0000-4000-8000-000000000001)";

test("tables, callouts, code, looks and links go back as well, and what others wrote in them stays", () => {
  const table = "| Boat | Day |\n| --- | --- |\n| Anna | Monday |\n| Bertha | Friday |";
  const kinds = {
    table: ["Boats", `Boats\n\n${table}`],
    row: [table, `${table}\n| Clara | Sunday |`],
    cell: [table, table.replace("Monday", "Tuesday")],
    column: [
      table,
      "| Boat | Day | At |\n| --- | --- | --- |\n| Anna | Monday | 9 |\n| Bertha | Friday | 7 |",
    ],
    callout: ["Mind the tide", "> 💡 Mind the tide"],
    icon: ["> 💡 Mind the tide", "> 🌊 Mind the tide, twice"],
    code: ["```ts\nland();\n```", '```ts\nland({ side: "west" });\n```'],
    link: ["See the tides", "See the [tides](https://example.com/tides)"],
    looks: ["See **the** tides", "See `the` *tides*"],
    page: [`See ${tides} today`, "See them today"],
  } as const;
  for (const [kind, [start, claude]] of Object.entries(kinds)) {
    const after = `${claude}\n\nMine`;
    expect({ kind, ...undone(start, claude) }).toEqual({ kind, says: start, left: [] });
    expect({ kind, ...undone(start, claude, after) }).toEqual({
      kind,
      says: `${start}\n\nMine`,
      left: [],
    });
  }
  // Someone's words in a cell beside Claude's.
  const [, claude] = kinds.cell;
  expect(undone(table, claude, claude.replace("Friday", "Saturday"))).toEqual({
    says: table.replace("Friday", "Saturday"),
    left: [],
  });
  // And in Claude's own cell.
  const theirs = claude.replace("Tuesday", "Wednesday");
  expect(undone(table, claude, theirs)).toEqual({ says: theirs, left: ["Wednesday"] });
});
