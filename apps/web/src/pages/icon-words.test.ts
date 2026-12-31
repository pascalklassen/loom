import { iconNames } from "@loom/contract";
import { firstLanguage, languages, speak } from "@loom/language";
import { afterEach, expect, test } from "vitest";
import { drawingOf } from "./drawn-icons.ts";
import { iconInWords, iconSections } from "./icon-list.ts";
import { emojiSections, named } from "./icon-words.ts";

afterEach(() => speak(firstLanguage));

const icons = (typed: string) => named(iconSections(), typed).map(({ sign }) => sign);
const emoji = (typed: string) => named(emojiSections(), typed).map(({ sign }) => sign);

test("every icon is in a category and has a drawing, as has each category's sign", () => {
  const listed = iconSections().flatMap((section) => section.listed.map(({ sign }) => sign));
  expect(iconNames.filter((name) => !listed.includes(name))).toEqual([]);
  const signs = [...iconSections(), ...emojiSections()].map(({ sign }) => sign);
  expect([...listed, ...signs].filter((name) => !drawingOf(name))).toEqual([]);
});

test.each(languages)("every one says in %s what it is", (language) => {
  speak(language);
  const listed = [...iconSections(), ...emojiSections()].flatMap((section) => section.listed);
  expect(listed.filter(({ called }) => called.trim() === "")).toEqual([]);
});

test("the ones that are called what is typed come first, then those it finds by another word", () => {
  expect(icons("house")[0]).toBe("house");
  expect(icons("tree").slice(0, 3)).toEqual(["tree-deciduous", "tree-palm", "tree-pine"]);
  expect(icons("birthday")).toContain("cake");
  // A word that only holds it isn't one of those.
  expect(icons("tree")).not.toContain("road");
  expect(emoji("rocket")).toEqual(["🚀"]);
});

test("they are found in German, and by their English names too", () => {
  speak("de-DE");
  expect(icons("rakete")).toEqual(["rocket"]);
  expect(icons("rocket")).toEqual(["rocket"]);
  expect(icons("wolke")).toContain("cloud-rain");
  expect(emoji("rakete")).toEqual(["🚀"]);
});

test("one that is in several categories is found once", () => {
  expect(icons("mail").filter((name) => name === "mail")).toHaveLength(1);
});

test("in a sentence one of Loom's own is a word", () => {
  expect(iconInWords("🚀")).toBe("🚀");
  expect(iconInWords(":rocket/blue:")).toBe("rocket");
  speak("de-DE");
  expect(iconInWords(":cloud-rain/blue:")).toBe("Regenwolke");
});
