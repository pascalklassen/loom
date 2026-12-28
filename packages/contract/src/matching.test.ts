import { expect, test } from "vitest";
import { foldText, matchesIn, typedWords } from "./matching.ts";

/** The texts with each match in brackets, or null for words that names alone are searched for. */
function marked(typed: string, ...texts: string[]): string[] | null {
  const words = typedWords(typed);
  if (!words) return null;
  const found = matchesIn(texts.map(foldText), words);
  return texts.map((text, index) =>
    found[index]!.reduceRight(
      (rest, { from, to }) => `${rest.slice(0, from)}[${rest.slice(from, to)}]${rest.slice(to)}`,
      text,
    ),
  );
}

const table: [what: string, typed: string, text: string, found: string][] = [
  ["the end of a word", "übergabe", "Die Wohnungsübergabe", "Die Wohnungs[übergabe]"],
  ["the middle of a word", "back", "a playback, played", "a play[back], played"],
  ["every place", "plan", "Plan the plans", "[Plan] the [plan]s"],
  ["capitals typed", "ÜBERGABE", "die übergabe", "die [übergabe]"],
  ["no umlaut typed", "ubergabe", "Übergabe", "[Übergabe]"],
  ["an umlaut typed", "schön", "schon", "[schon]"],
  ["an umlaut in two parts", "ubergabe", "die U\u0308bergabe", "die [U\u0308bergabe]"],
  ["an accent at the end", "cafe", "Cafe\u0301 au lait", "[Cafe\u0301] au lait"],
  ["ss typed for ß", "strasse", "Die Straße hinauf", "Die [Straße] hinauf"],
  ["ß typed for ss", "straße", "Strasse", "[Strasse]"],
  ["half a ß", "stras", "Straße", "[Straß]e"],
  ["a capital ß", "strasse", "STRAẞE", "[STRAẞE]"],
  ["after letters that fold longer", "ende", "ßß Ende", "ßß [Ende]"],
  ["after a sign of two units", "ende", "🎉🎉 Ende", "🎉🎉 [Ende]"],
  ["signs as they are", "a.b(c", "aXb(c and a.b(c", "aXb(c and [a.b(c]"],
  [
    "words in any order",
    "umzug übergabe",
    "Übergabe nach dem Umzug",
    "[Übergabe] nach dem [Umzug]",
  ],
  ["one of the words missing", "umzug übergabe", "Nur der Umzug", "Nur der Umzug"],
  [
    "words side by side are one match",
    "back  up",
    "We back up. Back then",
    "We [back up]. [Back] then",
  ],
  ["the same word again is another", "very", "very very", "[very] [very]"],
  ["one word in another", "gabe übergabe", "Übergabe, Gabe", "[Übergabe], [Gabe]"],
  ["a phrase", "failed check", "A failed check failed", "A [failed check] [failed]"],
  ["a short word has to be there", "übergabe um", "Übergabe am Montag", "Übergabe am Montag"],
  ["but is no match by itself", "übergabe um", "Um 9 ist Übergabe", "Um 9 ist [Übergabe]"],
  ["no typo forgiven", "datenbnk", "Datenbank", "Datenbank"],
  ["other alphabets", "москва", "Москва", "[Москва]"],
];

test.each(table)("%s: %s", (_what, typed, text, found) => {
  expect(marked(typed, text)).toEqual([found]);
});

test.each(["", "  ", "a", "ab", "Öl", "um 9"])("%j is for names alone", (typed) => {
  expect(marked(typed, "um 9 Uhr, ab dem Öl")).toBeNull();
});

test("the passages with every word come before those with some of them", () => {
  expect(marked("umzug übergabe", "Umzug", "Umzug mit Übergabe", "Übergabe")).toEqual([
    "Umzug",
    "[Umzug] mit [Übergabe]",
    "Übergabe",
  ]);
});

test("words spread over the passages are found where they are", () => {
  expect(marked("umzug übergabe", "Umzug", "Nichts", "Übergabe")).toEqual([
    "[Umzug]",
    "Nichts",
    "[Übergabe]",
  ]);
});

test("a word that is nowhere leaves nothing", () => {
  expect(marked("umzug kisten", "Umzug", "Übergabe")).toEqual(["Umzug", "Übergabe"]);
});
