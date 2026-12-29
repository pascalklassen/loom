// When two names are the same, as a table; and which one is meant where a Database has
// two that are, from before that was asked.

import { expect, test } from "vitest";
import { formulasOf, oneCalled, sameName, type DatabaseSetup } from "./index.ts";

test.each([
  ["Small", "small", true],
  ["Straße", "STRASSE", true],
  ["Straße", "Strasse", true],
  // One letter, or an e with its accent behind it.
  ["Caf\u00e9", "Cafe\u0301", true],
  ["Due date", " Due  date ", true],
  ["Due date", "Due\u00a0date", true],
  ["Café", "Cafe", false],
  ["Due date", "Duedate", false],
  ["Small", "Smaller", false],
])("%j and %j: %j", (a, b, same) => {
  expect(sameName(a, b)).toBe(same);
  expect(sameName(b, a)).toBe(same);
});

const streets = ["Straße", "STRASSE", "Due  date", "Due date"].map((name) => ({ name }));
test.each([
  ["Straße", "Straße"],
  ["STRASSE", "STRASSE"],
  // Only capitals away from one of them.
  ["strasse", "STRASSE"],
  ["straße", "Straße"],
  ["Due date", "Due date"],
  ["due date", "Due date"],
  ["Due  date", "Due  date"],
  ["Due   date", "Due  date"],
  ["Road", undefined],
])("%j means %j", (name, found) => expect(oneCalled(streets, name)?.name).toBe(found));

test("a line finds each of two such Properties and values, and keeps them apart", () => {
  const databases: DatabaseSetup[] = [
    {
      id: "homes",
      name: "Homes",
      properties: [
        { id: "a", name: "Straße", type: "number" },
        { id: "b", name: "STRASSE", type: "number" },
        {
          id: "c",
          name: "Kind",
          type: "choice",
          values: [
            { id: "x", name: "Groß" },
            { id: "y", name: "GROSS" },
          ],
        },
      ],
    },
  ];
  const formulas = formulasOf(databases);
  const stored = (line: string) => formulas.read(line, { database: "homes" }).formula?.stored;
  expect(stored("[Straße]-[STRASSE]")).toBe("{property:a}-{property:b}");
  expect(stored("[strasse]")).toBe("{property:b}");
  expect(stored('[Kind]="GROSS"')).toBe("{property:c}={value:c:y}");
  expect(stored('[Kind]="gross"')).toBe("{property:c}={value:c:y}");
  expect(stored('[Kind]="groß"')).toBe("{property:c}={value:c:x}");
  for (const line of ["{property:b}", "{property:c}={value:c:y}"]) {
    expect(formulas.open(line, { database: "homes" }).formula?.stored).toBe(line);
  }
});
