import { expect, test } from "vitest";
import { codeSearch } from "./search.ts";

test("Code's tab names a tab and drops anything else", () => {
  expect(codeSearch.parse({ tab: "file:src/app.ts" })).toEqual({ tab: "file:src/app.ts" });
  expect(codeSearch.parse({})).toEqual({ tab: undefined });
  // Files, in the right sidebar, is not a tab, and a file needs its path.
  expect(codeSearch.parse({ tab: "files" })).toEqual({ tab: undefined });
  expect(codeSearch.parse({ tab: "file:" })).toEqual({ tab: undefined });
  // Pages of their own now, or gone.
  expect(codeSearch.parse({ tab: "compare" })).toEqual({ tab: undefined });
  expect(codeSearch.parse({ tab: "settings" })).toEqual({ tab: undefined });
  expect(codeSearch.parse({ tab: "thread:x" })).toEqual({ tab: undefined });
  expect(codeSearch.parse({ tab: 3 })).toEqual({ tab: undefined });
});

test("Code's lines are lines of a file and drops anything else", () => {
  const tab = "file:src/app.ts";
  expect(codeSearch.parse({ tab, lines: "L40-L52" })).toEqual({ tab, lines: "L40-L52" });
  expect(codeSearch.parse({ tab, lines: "L7" })).toEqual({ tab, lines: "L7" });
  for (const lines of ["40", "L0", "L9-L3", "", 40]) {
    expect(codeSearch.parse({ tab, lines })).toEqual({ tab, lines: undefined });
  }
});

test("Code's panel names Files, Changes or Search and drops anything else", () => {
  expect(codeSearch.parse({ panel: "changes", tab: "diff:a.ts" })).toEqual({
    panel: "changes",
    tab: "diff:a.ts",
  });
  expect(codeSearch.parse({ panel: "search" })).toEqual({ panel: "search" });
  // A tab is named by `tab`, never by `panel`.
  expect(codeSearch.parse({ panel: "file" })).toEqual({ panel: undefined });
  expect(codeSearch.parse({ panel: "inbox" })).toEqual({ panel: undefined });
});
