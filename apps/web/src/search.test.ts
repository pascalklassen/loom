import { expect, test } from "vitest";
import { codeSearch } from "./search.ts";

test("Code's tab names a tab and drops anything else", () => {
  expect(codeSearch.parse({ tab: "compare" })).toEqual({ tab: "compare" });
  expect(codeSearch.parse({ tab: "file:src/app.ts" })).toEqual({ tab: "file:src/app.ts" });
  expect(codeSearch.parse({})).toEqual({ tab: undefined });
  // Files, in the right sidebar, is not a tab, a file needs its path, and a single tab has none.
  expect(codeSearch.parse({ tab: "files" })).toEqual({ tab: undefined });
  expect(codeSearch.parse({ tab: "file:" })).toEqual({ tab: undefined });
  expect(codeSearch.parse({ tab: "compare:x" })).toEqual({ tab: undefined });
  // Pages of their own now.
  expect(codeSearch.parse({ tab: "settings" })).toEqual({ tab: undefined });
  expect(codeSearch.parse({ tab: "thread:x" })).toEqual({ tab: undefined });
  expect(codeSearch.parse({ tab: 3 })).toEqual({ tab: undefined });
});

test("Code's panel names Files or Changes and drops anything else", () => {
  expect(codeSearch.parse({ panel: "changes", tab: "diff:a.ts" })).toEqual({
    panel: "changes",
    tab: "diff:a.ts",
  });
  // A tab is named by `tab`, never by `panel`.
  expect(codeSearch.parse({ panel: "file" })).toEqual({ panel: undefined });
  expect(codeSearch.parse({ panel: "inbox" })).toEqual({ panel: undefined });
});
