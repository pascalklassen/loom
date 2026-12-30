// What a Database says about itself, in German. English is what the other tests read.

import type { Repeat, SetupEdit, ViewLayout } from "@loom/contract";
import { speak } from "@loom/language";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { RepeatNames } from "./repeats.ts";
import {
  aheads,
  isTitleNamed,
  newSetup,
  repeatInWords,
  setupInWords,
  titleNameOf,
  typeName,
  weekdayNames,
} from "./index.ts";

beforeAll(() => speak("de-DE"));
afterAll(() => speak("en-US"));

describe("a repeat", () => {
  const monthly: Repeat = { every: 1, unit: "month", from: "2026-12-01", ahead: 0 };
  test.for<[Partial<Repeat>, string, RepeatNames?]>([
    [{}, "jeden Monat am 1."],
    [
      { every: 2, unit: "week", weekdays: [1, 3], ahead: 14 },
      "alle 2 Wochen am Montag und Mittwoch, 2 Wochen im Voraus",
    ],
    [{ monthday: 31, ahead: 365 }, "jeden Monat am letzten Tag, ein Jahr im Voraus"],
    [{ unit: "year", every: 3, ahead: 1 }, "alle 3 Jahre am 1. Dez., einen Tag im Voraus"],
    [
      { each: { by: "contract", begins: "start" } },
      "jeden Monat, je Vertrag, ab Beginn",
      { by: "Vertrag", begins: "Beginn" },
    ],
  ])("%j is “%s”", ([changed, words, names]) => {
    expect(repeatInWords({ ...monthly, ...changed }, undefined, names)).toBe(words);
  });

  test("is chosen by days of its own language", () => {
    expect(weekdayNames()).toEqual(
      "Montag Dienstag Mittwoch Donnerstag Freitag Samstag Sonntag".split(" "),
    );
    expect(aheads(45).map(({ name }) => name)).toContain("45 Tage vorher");
  });
});

const said = (edit: Partial<SetupEdit> & Pick<SetupEdit, "of" | "field">) =>
  setupInWords(edit as SetupEdit, {
    property: "Preis",
    view: "Offen",
    titleOf: () => "Verträge",
  });

describe("a change", () => {
  test.for<[ViewLayout, string]>([
    ["table", "„Offen“ zur Tabelle gemacht"],
    ["calendar", "„Offen“ zum Kalender gemacht"],
    ["figures", "„Offen“ zu Kennzahlen gemacht"],
  ])("to the layout %s is “%s”", ([to, words]) => {
    expect(said({ of: "view", field: "layout", to })).toBe(words);
  });

  test("names what it is about", () => {
    expect(said({ of: "property", field: "deleted", to: true })).toBe("Preis gelöscht");
    expect(said({ of: "database", field: "titleName", before: null, to: "Auftrag" })).toBe(
      "Titel in Auftrag umbenannt",
    );
  });
});

test("the title and the types have German names, and “Title” still means the title", () => {
  const setup = newSetup([], () => "view");
  expect(titleNameOf(setup)).toBe("Titel");
  expect(["Titel", "title"].map((name) => isTitleNamed(name, setup))).toEqual([true, true]);
  expect(typeName("choice")).toBe("Auswahl");
});
