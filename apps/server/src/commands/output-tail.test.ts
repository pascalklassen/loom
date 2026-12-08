import { expect, test } from "vitest";
import { maxTailBytes, OutputCollector, trimOutput } from "./output-tail.ts";

const lines = (count: number, prefix = "line") =>
  Array.from({ length: count }, (_, i) => `${prefix} ${i + 1}`);

test("short output is kept whole", () => {
  expect(trimOutput("one\ntwo\n")).toBe("one\ntwo");
});

test("the last 100 lines stay, with earlier error lines and the gaps between", () => {
  const text = [
    ...lines(10),
    "src/a.ts(3,1): error TS2304: Cannot find name 'x'",
    ...lines(200, "more"),
  ].join("\n");
  const trimmed = trimOutput(text).split("\n");
  expect(trimmed.slice(0, 3)).toEqual([
    "… 10 lines left out",
    "src/a.ts(3,1): error TS2304: Cannot find name 'x'",
    "… 100 lines left out",
  ]);
  expect(trimmed.slice(3)).toEqual(lines(200, "more").slice(100));
});

test("the result stays within 16 KiB", () => {
  const text = [...lines(5000, "FAIL x"), ...lines(100, "y".repeat(400))].join("\n");
  const trimmed = trimOutput(text);
  expect(Buffer.byteLength(trimmed)).toBeLessThanOrEqual(maxTailBytes + 64);
  expect(trimmed.endsWith(`${"y".repeat(400)} 100`)).toBe(true);
});

test("a line redrawn with carriage returns keeps its last drawing", () => {
  expect(trimOutput("progress 10%\rprogress 50%\rprogress 100%\ndone")).toBe("progress 100%\ndone");
});

test("a collector keeps early errors once the output outgrows memory", () => {
  const collector = new OutputCollector();
  collector.push("fatal: early trouble\n");
  const filler = `${"z".repeat(1000)}\n`;
  for (let i = 0; i < 6000; i += 1) collector.push(filler);
  collector.push("the end\n");
  const trimmed = collector.trimmed();
  expect(trimmed).toContain("fatal: early trouble");
  expect(trimmed.endsWith("the end")).toBe(true);
});
