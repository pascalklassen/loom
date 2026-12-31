import { expect, test } from "vitest";
import { pdfFileName, sheetIn } from "./sheets.ts";

test("sheets are A4, but where people print on Letter", () => {
  expect(sheetIn("DE")).toBe("A4");
  expect(sheetIn("us")).toBe("Letter");
  expect(sheetIn("")).toBe("A4");
});

test.each([
  ["Beds", "Beds.pdf"],
  ["Angebot 12/2026: Garten?", "Angebot 12-2026- Garten-.pdf"],
  ["Plan…", "Plan….pdf"],
  ["Notes.", "Notes.pdf"],
  ["  ", "Loom.pdf"],
  ["a".repeat(300), `${"a".repeat(100)}.pdf`],
])("%j is kept as %s", (title, name) => {
  expect(pdfFileName(title)).toBe(name);
});
