import { afterEach, expect, test } from "vitest";
import {
  agoInWords,
  dateFormat,
  firstLanguage,
  inFigures,
  speak,
  writeLike,
  writingLike,
  writtenLike,
} from "./index.ts";

afterEach(() => {
  writeLike(null);
  speak(firstLanguage);
});

const at = new Date(2027, 0, 5, 18, 7);
const moment = dateFormat({ dateStyle: "medium", timeStyle: "short" });

test.each([
  ["en-US", null, "1,234.5", "5 Jan 2027, 18:07"],
  ["en-US", "de-DE", "1.234,5", "5 Jan 2027, 18:07"],
  ["en-US", "en-US", "1,234.5", "Jan 5, 2027, 6:07 PM"],
  ["de-DE", "de-DE", "1.234,5", "05.01.2027, 18:07"],
  // German months have no form of the US.
  ["de-DE", "en-US", "1,234.5", "05.01.2027, 18:07"],
] as const)("%s with numbers and dates like %s: %s, %s", (language, way, number, day) => {
  speak(language);
  writeLike(way);
  expect(inFigures(1234.5)).toBe(number);
  expect(moment(at).replaceAll(/\s/g, " ")).toBe(day);
});

test("what is written for someone else leaves the way as it was, also where it fails", () => {
  expect(writingLike("de-DE", () => inFigures(1.5))).toBe("1,5");
  expect(() =>
    writingLike("de-DE", () => {
      throw new Error("no");
    }),
  ).toThrow("no");
  expect(writtenLike()).toBeNull();
});

test("how long ago follows the language", () => {
  writeLike("de-DE");
  expect(agoInWords(-5, "minute")).toBe("5 minutes ago");
  speak("de-DE");
  expect(agoInWords(-1, "day")).toBe("gestern");
});
