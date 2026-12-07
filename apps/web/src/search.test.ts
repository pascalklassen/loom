import { expect, test } from "vitest";
import { shellSearch, ticksSearch } from "./search.ts";

test("ticks rate parses from the URL and falls back to 5", () => {
  expect(ticksSearch.parse({ rate: 10 })).toEqual({ rate: 10 });
  expect(ticksSearch.parse({ rate: "2" })).toEqual({ rate: 2 });
  expect(ticksSearch.parse({})).toEqual({ rate: 5 });
  expect(ticksSearch.parse({ rate: 0 })).toEqual({ rate: 5 });
  expect(ticksSearch.parse({ rate: 21 })).toEqual({ rate: 5 });
  expect(ticksSearch.parse({ rate: 1.5 })).toEqual({ rate: 5 });
  expect(ticksSearch.parse({ rate: "fast" })).toEqual({ rate: 5 });
});

test("beside keeps a chat target and drops anything else", () => {
  expect(shellSearch.parse({ beside: "chat:c1" })).toEqual({ beside: "chat:c1" });
  expect(shellSearch.parse({})).toEqual({ beside: undefined });
  expect(shellSearch.parse({ beside: "file:/etc/passwd" })).toEqual({ beside: undefined });
  expect(shellSearch.parse({ beside: 3 })).toEqual({ beside: undefined });
});
