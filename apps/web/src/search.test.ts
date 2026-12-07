import { expect, test } from "vitest";
import { ticksSearch } from "./search.ts";

test("ticks rate parses from the URL and falls back to 5", () => {
  expect(ticksSearch.parse({ rate: 10 })).toEqual({ rate: 10 });
  expect(ticksSearch.parse({ rate: "2" })).toEqual({ rate: 2 });
  expect(ticksSearch.parse({})).toEqual({ rate: 5 });
  expect(ticksSearch.parse({ rate: 0 })).toEqual({ rate: 5 });
  expect(ticksSearch.parse({ rate: 21 })).toEqual({ rate: 5 });
  expect(ticksSearch.parse({ rate: 1.5 })).toEqual({ rate: 5 });
  expect(ticksSearch.parse({ rate: "fast" })).toEqual({ rate: 5 });
});
