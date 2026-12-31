import { iconNamed, iconNames } from "@loom/contract";
import { firstLanguage, languages, speak } from "@loom/language";
import { afterEach, expect, test } from "vitest";
import { drawingOf } from "./drawn-lucide.ts";
import { iconInWords, iconSections } from "./icon-list.ts";
import { emojiSections, named } from "./icon-words.ts";

afterEach(() => speak(firstLanguage));

const icons = (typed: string) => named(iconSections(), typed).map(({ sign }) => sign);
const emoji = (typed: string) => named(emojiSections(), typed).map(({ sign }) => sign);

test("every icon has a drawing, as has each category's sign", () => {
  const files = import.meta.glob<string[]>("./material-icons/*.json", {
    import: "default",
    eager: true,
  });
  const drawings = Object.values(files).flat();
  expect(drawings).toHaveLength(iconNames.length);
  expect(drawings.filter((outline) => !/^[Mm][\d-]/.test(outline))).toEqual([]);
  const signs = [...iconSections(), ...emojiSections()].map(({ sign }) => sign);
  expect(signs.filter((name) => !iconNames.includes(name))).toEqual([]);
});

test("one of Lucide's that has no match is drawn as it was", () => {
  const kept = ["squirrel", "cat", "sword", "anvil"].map((name) => iconNamed(name)!);
  expect(kept.filter((name) => !iconNames.includes(name) && !drawingOf(name))).toEqual([]);
});

test.each(languages)("every one says in %s what it is", (language) => {
  speak(language);
  const listed = [...iconSections(), ...emojiSections()].flatMap((section) => section.listed);
  expect(listed.filter(({ called }) => called.trim() === "")).toEqual([]);
});

test("the ones that are called what is typed come first, then those it finds by another word", () => {
  expect(icons("house")[0]).toBe("house");
  expect(icons("wallet")[0]).toBe("wallet");
  expect(icons("birthday")).toContain("cake");
  // A word that only holds it isn't one of those.
  expect(icons("cat")).not.toContain("calendar_month");
  expect(emoji("rocket")).toEqual(["🚀"]);
});

test("they are found in German, and by their English names too", () => {
  speak("de-DE");
  expect(icons("rakete")[0]).toBe("rocket");
  expect(icons("rocket").slice(0, 2)).toContain("rocket");
  expect(icons("wassertropfen")[0]).toBe("water_drop");
  expect(emoji("rakete")).toEqual(["🚀"]);
});

test("in a sentence one of Loom's own is a word", () => {
  expect(iconInWords("🚀")).toBe("🚀");
  expect(iconInWords(":rocket/blue:")).toBe("rocket");
  speak("de-DE");
  expect(iconInWords(":water_drop/blue:")).toBe("Wassertropfen");
});
