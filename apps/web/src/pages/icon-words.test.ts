import { iconNames } from "@loom/contract";
import { firstLanguage, languages, speak } from "@loom/language";
import { afterEach, expect, test } from "vitest";
import { emojiNamed, iconInWords, iconsNamed } from "./icon-words.ts";

afterEach(() => speak(firstLanguage));

test.each(languages)("every icon can be found in %s", (language) => {
  speak(language);
  const icons = iconsNamed("");
  expect(icons.map(({ sign }) => sign)).toEqual(iconNames);
  expect(icons.filter(({ words }) => words.trim() === "")).toEqual([]);
});

test("the ones whose words start with what is typed come first", () => {
  expect(iconsNamed("tree").map(({ sign }) => sign)[0]).toBe("list-tree");
  expect(iconsNamed("rock").map(({ sign }) => sign)).toEqual(["rocket"]);
  speak("de-DE");
  expect(iconsNamed("rakete").map(({ sign }) => sign)).toEqual(["rocket"]);
  expect(emojiNamed("rakete").map(({ sign }) => sign)).toEqual(["🚀"]);
});

test("in a sentence one of Loom's own is a word", () => {
  expect(iconInWords("🚀")).toBe("🚀");
  expect(iconInWords(":rocket/blue:")).toBe("rocket");
  speak("de-DE");
  expect(iconInWords(":rocket/blue:")).toBe("Rakete");
});
