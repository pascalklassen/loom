import { expect, test } from "vitest";
import { ticksSearch, workbenchSearch } from "./search.ts";

test("ticks rate parses from the URL and falls back to 5", () => {
  expect(ticksSearch.parse({ rate: 10 })).toEqual({ rate: 10 });
  expect(ticksSearch.parse({ rate: "2" })).toEqual({ rate: 2 });
  expect(ticksSearch.parse({})).toEqual({ rate: 5 });
  expect(ticksSearch.parse({ rate: 0 })).toEqual({ rate: 5 });
  expect(ticksSearch.parse({ rate: 21 })).toEqual({ rate: 5 });
  expect(ticksSearch.parse({ rate: 1.5 })).toEqual({ rate: 5 });
  expect(ticksSearch.parse({ rate: "fast" })).toEqual({ rate: 5 });
});

test("the workbench's tab names a tab and drops anything else", () => {
  expect(workbenchSearch.parse({ tab: "settings" })).toEqual({ tab: "settings" });
  expect(workbenchSearch.parse({ tab: "file:src/app.ts" })).toEqual({ tab: "file:src/app.ts" });
  expect(workbenchSearch.parse({})).toEqual({ tab: undefined });
  // A dockable panel is not a tab, a file needs its path, and a single tab has none.
  expect(workbenchSearch.parse({ tab: "agent" })).toEqual({ tab: undefined });
  expect(workbenchSearch.parse({ tab: "file:" })).toEqual({ tab: undefined });
  expect(workbenchSearch.parse({ tab: "settings:x" })).toEqual({ tab: undefined });
  expect(workbenchSearch.parse({ tab: 3 })).toEqual({ tab: undefined });
});
