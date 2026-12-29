import { expect, test } from "vitest";
import { changedLines } from "./changed-lines.ts";

const text = (...lines: string[]) => lines.join("\n\n");
const linesOf = (before: string, after: string) => changedLines(before, after).lines;

test("what differs comes with the lines around it, and what is the same is left out", () => {
  const before = text("A", "B", "C", "D", "E", "F", "G", "H");
  expect(linesOf(before, text("A", "B", "Cat", "D", "E", "F", "G", "H"))).toEqual([
    "…",
    "  B",
    "- C",
    "+ Cat",
    "  D",
    "…",
  ]);
  expect(linesOf(before, text("Ant", "B", "C", "Dog", "F", "G", "H", "I"))).toEqual([
    "- A",
    "+ Ant",
    "  B",
    "  C",
    "- D",
    "- E",
    "+ Dog",
    "  F",
    "…",
    "  H",
    "+ I",
  ]);
});

test("a text that comes or goes whole has nothing around it", () => {
  expect(linesOf("", "A")).toEqual(["+ A"]);
  expect(linesOf(text("A", "B"), "")).toEqual(["- A", "- B"]);
});

test("a long line is only said around the words that differ", () => {
  const [head, tail] = ["head ".repeat(200), " tail".repeat(200)];
  const { lines, isAll } = changedLines(`${head}red${tail}`, `${head}blue${tail}`);
  expect(isAll).toBe(true);
  for (const line of lines) expect(line.length).toBeLessThan(260);
  expect(lines).toEqual([
    expect.stringMatching(/^- ….*head red tail.*…$/),
    expect.stringMatching(/^\+ ….*head blue tail.*…$/),
  ]);
});

test("too much is cut, and that is said", () => {
  const { lines, isAll } = changedLines("", "new ".repeat(500));
  expect(isAll).toBe(false);
  expect(lines[0]!.length).toBeLessThan(700);
  const many = changedLines("", Array.from({ length: 900 }, (_, at) => `Line ${at}`).join("\n"));
  expect(many.isAll).toBe(false);
  expect(many.lines.join("\n").length).toBeLessThanOrEqual(6000);
});
