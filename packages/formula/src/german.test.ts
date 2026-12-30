// What a line that doesn't work says in German. The functions keep Excel's English names, and
// numbers their point; `wrong.test.ts` has all of it in English.

import { speak } from "@loom/language";
import { afterAll, beforeAll, expect, test } from "vitest";
import { functions, shapeOf } from "./functions.ts";
import { formulasOf } from "./index.ts";
import { databases } from "./testing/sample.ts";

beforeAll(() => speak("de-DE"));
afterAll(() => speak("en-US"));

const read = (line: string) => formulasOf(databases).read(line, { database: "tasks" });

test.for([
  ["SUM([Note])", "SUM braucht eine Zahl, aber Note ist Text."],
  [
    "[Waits for].[Price]",
    "Das können mehrere Werte sein, und eine Formel ergibt einen. Eine Funktion wie SUM oder MAX macht einen daraus.",
  ],
  ["[Price]*1,5", "„,“ passt hier nicht. Eine Zahl schreibst du mit Punkt: 2.5."],
  ["COUNTIFS([Tags],1)", "Loom hat keine Funktion namens COUNTIFS. Meinst du COUNTIF?"],
  [
    "COUNTIF([Waits for].[Price],[Note])",
    "COUNTIF durchsucht Zahlen und braucht eine Zahl, aber Note ist Text.",
  ],
  ["ROUND([Price])", "Das schreibst du so: ROUND(Zahl, Stellen)."],
])("%s says “%s”", ([line, words]) => {
  expect(read(line!).problem?.message).toBe(words);
});

test("the title goes by its name in both languages", () => {
  for (const line of ["LEN([Titel])", "LEN([Title])"]) expect(read(line).problem).toBeUndefined();
});

test("a function has its help in German", () => {
  const sum = functions.find(({ name }) => name === "SUM")!;
  expect(sum.about()).toBe("Addiert Zahlen. Leere werden ausgelassen.");
  expect(shapeOf(sum)).toBe("SUM(Zahlen,…)");
});
