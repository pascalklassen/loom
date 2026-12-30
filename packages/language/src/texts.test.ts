import { afterEach, expect, test } from "vitest";
import { de } from "./de.ts";
import { en } from "./en.ts";
import { firstLanguage, inEnglish, listed, speak, spoken, t } from "./index.ts";

afterEach(() => speak(firstLanguage));

test("a text takes its arguments in the order its language has them", () => {
  const removed = { title: "Beete", place: "Garten", project: "Haus" };
  expect(t("trash.pageBackInWithProject", removed)).toBe(
    "“Beete” is back in Garten, and so is the Project “Haus”.",
  );
  speak("de-DE");
  expect(spoken()).toBe("de-DE");
  expect(t("trash.pageBackInWithProject", removed)).toBe(
    "„Beete“ ist wieder in Garten, und auch das Projekt „Haus“ ist wieder da.",
  );
});

const rows = () => [0, 1, 2].map((count) => t("trash.rows", { count }));

test("a count picks the text", () => {
  expect(rows()).toEqual(["0 rows", "1 row", "2 rows"]);
  speak("de-DE");
  expect(rows()).toEqual(["0 Zeilen", "1 Zeile", "2 Zeilen"]);
});

test("what the person wrote stays as it is, whatever is in it", () => {
  const title = "<b>&amp;</b> {{title}} $t(trash.open)";
  expect(t("trash.askOne", { title })).toBe(`Delete “${title}” for good?`);
});

test("Claude reads English while Loom speaks German", () => {
  speak("de-DE");
  expect(inEnglish("trash.title")).toBe("Trash");
  expect(t("trash.title")).toBe("Papierkorb");
});

test("a list ends as its language ends one", () => {
  expect(listed(["Beds", "Paths", "Tools"])).toBe("Beds, Paths and Tools");
  speak("de-DE");
  expect(listed(["Beete", "Wege", "Geräte"])).toBe("Beete, Wege und Geräte");
});

/** Every text, by its whole name. */
const all = (texts: object, within = ""): [string, string][] =>
  Object.entries(texts).flatMap(([name, text]: [string, string | object]) =>
    typeof text === "string" ? [[within + name, text]] : all(text, `${within}${name}.`),
  );

const formsOf = (end: string) =>
  all(en).flatMap(([name]) => (name.endsWith(end) ? [name.slice(0, -end.length)] : []));

test("a text that depends on a count has both forms", () => {
  expect(formsOf("_one")).toEqual(formsOf("_other"));
});

// “ ends a quote in German, so each has a „ before it, and ” is English.
const isWrong = (text: string) =>
  text.includes("”") ||
  text.split("„").length !== text.split("“").length ||
  /\b(?:Sie|Ihnen|Ihre?[mnrs]?)\b/.test(text);

test("German has quotes of its own, and says du", () => {
  expect(all(de).filter(([, text]) => isWrong(text))).toEqual([]);
});
