import { afterEach, expect, test } from "vitest";
import { firstLanguage, speak } from "../texts.ts";
import { englishWords } from "./english.ts";
import { germanFinds, germanWords } from "./german.ts";
import { germanPieces, iconWords } from "./index.ts";
import { materialWords } from "./material-words.ts";

afterEach(() => speak(firstLanguage));

const named = (lines: string) =>
  lines
    .trim()
    .split("\n")
    .map((line) => line.slice(0, line.indexOf("=")));
const names = named(materialWords);

// After an update of the icons: give these a word in german.ts.
test("every piece of an icon's name has a German word, but for figures and letters", () => {
  const without = names.flatMap((name) =>
    germanPieces(name).flatMap(({ piece, words }) => (words ? [] : [piece])),
  );
  // As in "4k", "h1", "html" or "vr180".
  const same =
    /^(?:[a-z]{1,2}|[a-z]*\d\w*|aod|atr|avc|azm|ext|hevc|hls|html|http|ifl|iframe|ios|iot|iso|json|krx|lda|lte|mac|mma|mms|ods|odt|orp|pdf|php|rsvp|rtl|rtt|sos|sql|ssid|svideo|tsv|tty|tub|ugc|upi|voc|vrpano|wubi|wysiwyg|xml|yale)$/;
  expect([...new Set(without)].filter((piece) => !same.test(piece))).toEqual([]);
});

test("no word is there for an icon that isn't", () => {
  const used = new Set(names.flatMap((name) => germanPieces(name).map(({ piece }) => piece)));
  expect(named(germanWords).filter((piece) => !used.has(piece))).toEqual([]);
  const googles = new Set(names.flatMap((name) => iconWords(name).others));
  expect(named(germanFinds).filter((word) => !googles.has(word))).toEqual([]);
  expect(named(englishWords).filter((name) => !names.includes(name))).toEqual([]);
});

test("a name is put together from the longest pieces that have a word", () => {
  speak("de-DE");
  const called = ["water_drop", "lock_open", "thumb_up", "home_pin", "currency_pound"].map(
    (name) => iconWords(name).called,
  );
  expect(called).toEqual([
    "Wassertropfen",
    "Schloss offen",
    "Daumen hoch",
    "Zuhause auf der Karte",
    "Pfund",
  ]);
});

test("Google's words find it in German too", () => {
  speak("de-DE");
  expect(iconWords("pets").others).toContain("Hund");
  expect(iconWords("beach_access").others).toContain("Urlaub");
});
