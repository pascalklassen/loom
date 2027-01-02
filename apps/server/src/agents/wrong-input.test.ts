import { loomToolInputs, type LoomToolName } from "@loom/contract";
import { expect, test } from "vitest";
import { whatIsWrong } from "./wrong-input.ts";

function wrongWith(tool: LoomToolName, input: unknown): string[] {
  const { error } = loomToolInputs[tool].safeParse(input);
  return error ? whatIsWrong(error, loomToolInputs[tool]).split("\n") : [];
}

test("a parameter that isn't there is answered with those that are", () => {
  expect(wrongWith("find", { word: "quay" })).toEqual([
    "- There is no parameter `word` here. It takes: words, in, where, match, sorts, totals, groups, tasks, changedSince, list, after.",
  ]);
  const [line, ...others] = wrongWith("change_database", {
    database: "/pages/1",
    views: [{ view: "All", filters: [{ property: "Due", test: "today", days: 3 }] }],
  });
  expect(line).toBe(
    "- views[0].filters[0]: There is no parameter `days` here, but there is one in import_csv. It takes: property, test, value, part, number, words, day.",
  );
  expect(others).toEqual([]);
});

const wrongInFilter = (filter: object) =>
  wrongWith("change_database", { database: "/pages/1", views: [{ filters: [filter] }] });

test("what is wrong in a filter is said of the condition or the group it is in", () => {
  expect(wrongInFilter({ match: "any", filters: [{ property: "Due", test: "someday" }] })).toEqual([
    expect.stringMatching(/^- views\[0\]\.filters\[0\]\.filters\[0\]\.test: .*"today"/),
  ]);
  expect(wrongInFilter({ match: "either", filters: [{ property: "Due", test: "today" }] })).toEqual(
    [expect.stringMatching(/^- views\[0\]\.filters\[0\]\.match: .*"any"/)],
  );
  expect(wrongInFilter({ property: "Due", test: "today", wrod: 1 })[0]).toContain("`wrod` here.");
});

test("one that belongs elsewhere is told where", () => {
  expect(wrongWith("change_database", { database: "/pages/1", layout: "board" })[0]).toMatch(
    /^- There is no parameter `layout` here, but there is one in `views` of change_database\./,
  );
  const both = wrongWith("create", { pages: [{ title: "Rent", repeats: [], remind: [] }] });
  expect(both[0]).toContain("`repeats` here, but there is one in change_database.");
  expect(both[1]).toContain("`remind` here, but there is one in `pages.database.properties`");
});

test("everything that is wrong is said at once, each with its place", () => {
  const lines = wrongWith("change_database", {
    database: "/pages/1",
    add: [{ name: "Paid", type: "?" }],
    change: [{ property: "Due", remind: [{ before: 9999, at: "18:00" }] }],
    viws: [],
  });
  expect(lines).toHaveLength(3);
  expect(lines[0]).toMatch(/^- add\[0\]\.type: .*"button"/);
  expect(lines[1]).toMatch(/^- change\[0\]\.remind\[0\]\.before: /);
  expect(lines[2]).toMatch(/^- There is no parameter `viws` here\./);
});

test("a value of a type that none takes is told which there are", () => {
  expect(wrongWith("edit", { edits: [{ page: "/pages/1", values: { Size: { is: 1 } } }] })).toEqual(
    ["- edits[0].values.Size: This needs a string or number or boolean or array"],
  );
});

test("what an agent sends is not said back at length", () => {
  const input = Object.fromEntries(
    Array.from({ length: 50 }, (_, at) => [`${at}${"x".repeat(5000)}`, 1]),
  );
  expect(wrongWith("find", input).join("\n").length).toBeLessThan(2000);
});
