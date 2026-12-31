import { afterEach, expect, test } from "vitest";
import { firstLanguage, speak } from "../texts.ts";
import { englishWords } from "./english.ts";
import { germanWords } from "./german.ts";
import { germanPieces, iconWords } from "./index.ts";
import { lucideWords } from "./lucide-words.ts";

afterEach(() => speak(firstLanguage));

const named = (lines: string) =>
  lines
    .trim()
    .split("\n")
    .map((line) => line.slice(0, line.indexOf("=")));
const names = named(lucideWords);

// After an update of Lucide: give these a word in german.ts.
test("every piece of an icon's name has a German word, but for figures and letters", () => {
  const without = names.flatMap((name) =>
    germanPieces(name).flatMap(({ piece, words }) => (words ? [] : [piece])),
  );
  const same = /^(?:[a-z]|\d+|\dx\d|3d|xml)$/;
  expect([...new Set(without)].filter((piece) => !same.test(piece))).toEqual([]);
});

test("no word is there for an icon that isn't", () => {
  const used = new Set(names.flatMap((name) => germanPieces(name).map(({ piece }) => piece)));
  expect(named(germanWords).filter((piece) => !used.has(piece))).toEqual([]);
  expect(named(englishWords).filter((name) => !names.includes(name))).toEqual([]);
});

test("a name is put together from the longest pieces that have a word", () => {
  speak("de-DE");
  const called = ["cloud-rain", "cloud-off", "bell-ring", "letter-a", "armenian-dram"].map(
    (name) => iconWords(name).called,
  );
  expect(called).toEqual([
    "Regenwolke",
    "Wolke aus",
    "Glocke läutet",
    "Buchstabe A",
    "Armenischer Dram",
  ]);
});
