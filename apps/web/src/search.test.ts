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
  expect(workbenchSearch.parse({})).toEqual({ tab: undefined, thread: undefined });
  // A dockable panel is not a tab, a file needs its path, and a single tab has none.
  expect(workbenchSearch.parse({ tab: "agent" })).toEqual({ tab: undefined });
  expect(workbenchSearch.parse({ tab: "file:" })).toEqual({ tab: undefined });
  expect(workbenchSearch.parse({ tab: "settings:x" })).toEqual({ tab: undefined });
  expect(workbenchSearch.parse({ tab: 3 })).toEqual({ tab: undefined });
});

test("the workbench's thread names a Session and drops anything else", () => {
  const id = "5a3c1f0e-8d2b-4c6a-9e71-2b4d6f8a0c11";
  expect(workbenchSearch.parse({ thread: id })).toEqual({ tab: undefined, thread: id });
  expect(workbenchSearch.parse({ tab: "settings", thread: id })).toEqual({
    tab: "settings",
    thread: id,
  });
  expect(workbenchSearch.parse({ thread: "" })).toEqual({ tab: undefined, thread: undefined });
  expect(workbenchSearch.parse({ thread: 7 })).toEqual({ tab: undefined, thread: undefined });
});

test("the workbench's panel names a dockable panel and drops anything else", () => {
  expect(workbenchSearch.parse({ panel: "inbox" })).toEqual({ panel: "inbox" });
  expect(workbenchSearch.parse({ panel: "agent", tab: "settings" })).toEqual({
    panel: "agent",
    tab: "settings",
  });
  // A tab is named by `tab`, never by `panel`.
  expect(workbenchSearch.parse({ panel: "settings" })).toEqual({ panel: undefined });
  expect(workbenchSearch.parse({ panel: "file" })).toEqual({ panel: undefined });
  expect(workbenchSearch.parse({ panel: "nothing" })).toEqual({ panel: undefined });
});
