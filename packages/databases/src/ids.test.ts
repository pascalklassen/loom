import type { Property } from "@loom/contract";
import { expect, test } from "vitest";
import { idInWords, readId, tidyPrefix } from "./numbers.ts";
import { fittingValue, readValue, valueInWords } from "./values.ts";
import { testsFor } from "./views.ts";

const ofJobs: Property = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "ID",
  type: "id",
  position: 0,
  deleted: false,
  prefix: "JOB",
};

test("an ID is its number after its prefix, and never has a comma", () => {
  expect(idInWords(12, { prefix: "JOB" })).toBe("JOB-12");
  expect(idInWords(12_000, {})).toBe("12000");
  expect(valueInWords(ofJobs, 1200)).toBe("JOB-1200");
});

const read = (words: string) => readId(words, { prefix: "JOB" });

test("it is typed with its prefix or without", () => {
  expect(["JOB-12", "job 12", " 12 ", "JOB12", "-12"].map(read)).toEqual([12, 12, 12, 12, 12]);
  expect(["TASK-12", "JOB", "", "12a", "1.5"].flatMap((words) => read(words) ?? [])).toEqual([]);
  expect(readId("12", {})).toBe(12);
  // A prefix may be of figures itself.
  expect(readId("26-7", { prefix: "26" })).toBe(7);
  expect(readValue(ofJobs, "JOB-12", "2026-12-15")).toEqual({ value: 12 });
  expect(fittingValue(ofJobs, 12)).toBe(12);
  expect(fittingValue(ofJobs, 1.5)).toBeUndefined();
});

test("a prefix is kept without the dash that Loom puts after it", () => {
  expect(tidyPrefix(" JOB- ")).toBe("JOB");
  expect(tidyPrefix(" - ")).toBeNull();
  expect(tidyPrefix("")).toBeNull();
});

test("a View can ask for one, or for those after it", () => {
  expect(testsFor[ofJobs.type]).toEqual(["exactly", "less-than", "more-than"]);
});
