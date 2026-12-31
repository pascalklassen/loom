// What Search takes for a match, as tables of what is there, what is typed and
// what is found (https://github.com/pascalklassen/loom/issues/40).

import { expect, test } from "vitest";
import {
  excerptOf,
  fold,
  holdsEvery,
  marksIn,
  matchName,
  passageIn,
  plainText,
  searchWords,
} from "./search-match.ts";

/** A text with what is marked in it set in brackets, as the issue draws it. */
function bracketed(text: string, marks: readonly { start: number; end: number }[]): string {
  let shown = "";
  let at = 0;
  for (const { start, end } of marks) {
    shown += `${text.slice(at, start)}[${text.slice(start, end)}]`;
    at = end;
  }
  return shown + text.slice(at);
}

test.each([
  // Parts of words, anywhere.
  ["Wohnungsübergabe", "übergabe", "Wohnungs[übergabe]"],
  ["Übergabe an Claude", "übergabe", "[Übergabe] an Claude"],
  // Capitals, umlauts and ß don't matter, in either.
  ["Übergabe", "ubergabe", "[Übergabe]"],
  ["Ubergabe", "ÜBERGABE", "[Ubergabe]"],
  ["Straße 12", "strasse", "[Straße] 12"],
  ["Strasse 12", "straße", "[Strasse] 12"],
  ["Große Maße", "mass", "Große [Maß]e"],
  ["STRAẞE", "strasse", "[STRAẞE]"],
  ["Café Zoë", "zoe cafe", "[Café] [Zoë]"],
  // An umlaut written as two characters, as macOS names files.
  ["U\u0308bergabe um neun", "übergabe", "[U\u0308bergabe] um neun"],
  ["Œuvre, Ærø", "oeuvre aero", "[Œuvre], [Ærø]"],
  ["İstanbul", "istanbul", "[İstanbul]"],
  ["Don’t repeat it", "don't", "[Don’t] repeat it"],
  // Several words, in any order, each wherever it is.
  ["Schlüssel für die Übergabe", "übergabe schlüssel", "[Schlüssel] für die [Übergabe]"],
  ["der Keller und der Garten", "der", "[der] Keller und [der] Garten"],
  // Overlapping ones are one mark.
  ["Datenbank", "daten tenbank", "[Datenbank]"],
  ["🪴 Garten", "garten", "🪴 [Garten]"],
  // Signs mean nothing of their own.
  ["(100%) of it", "(100%)", "[(100%)] of it"],
  // Words in quotes only as they stand together, whichever quotes a keyboard has.
  ["The oak for the pergola, for the oak", '"the oak"', "[The oak] for the pergola, for [the oak]"],
  ["All my projects", "„my  Projects“", "All [my projects]"],
  ["My many projects", '"my projects"', "My many projects"],
  ["Beds and the oak", '"the oak" beds', "[Beds] and [the oak]"],
  // The one that ends it isn't typed yet.
  ["All my projects", '"my pro', "All [my pro]jects"],
  ['A 5" pipe', '5"', 'A [5"] pipe'],
  ["Nothing here", "übergabe", "Nothing here"],
])("in “%s”, “%s” marks %s", (text, typed, marked) => {
  expect(bracketed(text, marksIn(text, searchWords(typed)))).toBe(marked);
});

test.each([
  ["Café\nGarden", "cafe", true],
  ["Café\nGarden", "garden CAF", true],
  ["Café\nGarden", "cafe shed", false],
  // A slip is none of the words.
  ["Garden", "gadren", false],
  ["Garden", " ", true],
])("“%s” holds every word of “%s”: %s", (text, typed, holds) => {
  expect(holdsEvery(text, searchWords(typed))).toBe(holds);
});

test.each([
  ["  Umzug   Übergabe ", ["umzug", "ubergabe"]],
  ["Loom loom LOOM", ["loom"]],
  [" \n ", []],
  ['umzug "Die  Übergabe" "" "', ["umzug", "die ubergabe"]],
])("“%s” is typed as the words %j", (typed, words) => {
  expect(searchWords(typed)).toEqual(words);
});

test("folding keeps the lines a text has", () => {
  expect(fold("Größe\n\nÜber ẞ\n")).toBe("grosse\n\nuber ss\n");
});

test.each([
  ["Datenbank", "Loom", "datenbank", "name"],
  ["Wohnungsübergabe", "Umzug", "ubergabe", "name"],
  // A Project's name counts as one of the words, but isn't enough alone.
  ["Wohnungsübergabe", "Umzug", "umzug übergabe", "name"],
  ["Wohnungsübergabe", "Umzug", "umzug", null],
  ["Umzug", null, "umzug", "name"],
  // Every word has to be there.
  ["Wohnungsübergabe", "Umzug", "übergabe schlüssel", null],
  // One or two letters find names.
  ["Pi and the garden", "Loom", "pi", "name"],
  // A slip: a letter too few, too many, another, or two swapped.
  ["Datenbank", "Loom", "Datenbnk", "typo"],
  ["Datenbank", "Loom", "Datennbank", "typo"],
  ["Datenbank", "Loom", "Datembank", "typo"],
  ["Datenbank", "Loom", "Datebnank", "typo"],
  ["Projektdatenbank", "Loom", "datenbnk", "typo"],
  ["Übergabe", "Loom", "übregabe", "typo"],
  ["Mietvertrag", "Umzug", "umzgu mietvertrag", "typo"],
  // Two in a long word.
  ["Wohnungsübergabe", "Umzug", "wonungsübergab", "typo"],
  ["Wohnungsübergabe", "Umzug", "wonungsubregabe", "typo"],
  // Not in a short one, nor where hardly anything is right.
  ["Chat", "Loom", "that", null],
  ["Plan", "Loom", "plna", null],
  ["Datenbank", "Loom", "dtnbnk", null],
  ["Mauer", "Loom", "dauer", null],
  ["Garden", "Loom", "harden", null],
] as const)("the name “%s” in %s for “%s”: %s", (name, project, typed, found) => {
  expect(matchName({ name, project }, searchWords(typed))).toBe(found);
});

test("a slip is marked where it was meant", () => {
  const words = searchWords("datenbnk");
  expect(bracketed("Die Datenbank", marksIn("Die Datenbank", words, { typos: true }))).toBe(
    "Die [Datenbank]",
  );
  expect(marksIn("Die Datenbank", words)).toEqual([]);
});

const letter = [
  "Montag, 14. Dezember",
  "Die Schlüssel liegen beim Nachbarn.\nSchlüsselübergabe um 9 Uhr, danach Kaffee.",
  "Übergabe",
];

test.each([
  // The line that holds the most of the words, else the first.
  ["übergabe", "Schlüssel[übergabe] um 9 Uhr, danach Kaffee."],
  ["kaffee schlüssel", "[Schlüssel]übergabe um 9 Uhr, danach [Kaffee]."],
  ["nachbarn", "Die Schlüssel liegen beim [Nachbarn]."],
  // Words that are elsewhere, such as in the name, take nothing from it.
  ["umzug kaffee", "Schlüsselübergabe um 9 Uhr, danach [Kaffee]."],
])("“%s” is found in the passage “%s”", (typed, marked) => {
  const passage = passageIn(letter, searchWords(typed));
  expect(passage && bracketed(passage.line, passage.marks)).toBe(marked);
});

test("a passage says where it is, and there is none without a match", () => {
  expect(passageIn(letter, searchWords("kaffee"))).toMatchObject({ text: 1, start: 36, from: 35 });
  expect(passageIn(letter, searchWords("garage"))).toBeNull();
});

test("a long line is cut to the words around the match", () => {
  const line = `${"Anfang ist hier. ".repeat(20)}Dann die Übergabe der Wohnung, und ${"so geht es weiter ".repeat(20)}`;
  const shown = excerptOf(passageIn([line], searchWords("übergabe"))!);
  expect(shown).toMatch(/^…\S.*Dann die Übergabe der Wohnung, und so geht es .*…$/);
  expect(shown.length).toBeLessThan(180);
  expect(shown.indexOf("Übergabe")).toBeLessThan(40);
  // Short ones stay whole.
  expect(excerptOf(passageIn(["Übergabe um neun"], searchWords("neun"))!)).toBe("Übergabe um neun");
});

test("of several places in a long line, the one with most of the words shows", () => {
  const line = `Der Garten zuerst. ${"Dazwischen steht nichts davon. ".repeat(20)}Garten und Keller am Ende.`;
  const passage = passageIn([line], searchWords("keller garten"))!;
  expect(excerptOf(passage)).toContain("Garten und Keller");
});

test("what Claude writes is searched without its Markdown signs", () => {
  expect(
    plainText(
      "## The **key** handover\n\n- See [the plan](https://loom.invalid/plan) at `9:00`\n> *Soon*, in snake_case, 2 * 3\n```ts\nconst a = 1;\n```\n| Who | When |\n|---|:-:|\n| Ada | now |",
    ),
  ).toBe(
    "The key handover\n\nSee the plan at 9:00\nSoon, in snake_case, 2 * 3\n\nconst a = 1;\n\nWho  When\n\nAda  now",
  );
});
