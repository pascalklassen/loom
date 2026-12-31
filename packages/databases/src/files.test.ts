// Files as a row holds them: which texts are some, what they are called, and what a View and
// a Formula make of them.

import { fileHeld, heldFile, type Property, type RowValues, type View } from "@loom/contract";
import { expect, test } from "vitest";
import {
  filesHeld,
  fittingValue,
  isSortable,
  kindTrouble,
  readValue,
  rowsOf,
  valueInWords,
  workedOut,
} from "./index.ts";
import { momentAt, untouched } from "./testing/untouched.ts";

const property = (id: string, type: Property["type"], more: Partial<Property> = {}): Property => ({
  id,
  position: 0,
  name: id[0]!.toUpperCase() + id.slice(1),
  type,
  deleted: false,
  ...more,
});
const receipts = property("receipts", "files");
const id = (letter: string) => letter.repeat(64);
const bill = heldFile({ id: id("a"), name: "Bill 12/2026.pdf" });
const photo = heldFile({ id: id("b"), name: "photo.jpg" });
const today = "2026-12-31";

test("a file is one text, whatever its name has in it", () => {
  expect(bill).toBe(`${id("a")}/Bill 12/2026.pdf`);
  expect(fileHeld(bill)).toEqual({ id: id("a"), name: "Bill 12/2026.pdf" });
  expect(fileHeld(heldFile({ id: id("a"), name: "two\nlines.txt" }))?.name).toBe("two lines.txt");
  // A name that is too long keeps its ending.
  expect(fileHeld(heldFile({ id: id("a"), name: `${"x".repeat(400)}.pdf` }))?.name).toMatch(
    /^x{251}\.pdf$/,
  );
  for (const none of ["", "bill.pdf", id("a"), `${id("a")}/`, `${id("g")}/bill.pdf`]) {
    expect(fileHeld(none)).toBeNull();
  }
});

test("a row holds each content once, and nothing that is no file", () => {
  const again = heldFile({ id: id("a"), name: "the same bill.pdf" });
  expect(fittingValue(receipts, [bill, photo, again])).toEqual([bill, photo]);
  expect(fittingValue(receipts, [])).toBeNull();
  expect(fittingValue(receipts, ["bill.pdf"])).toBeUndefined();
  expect(fittingValue(receipts, bill)).toBeUndefined();
  expect(readValue(receipts, "bill.pdf", today)).toEqual({ trouble: "This isn't a file." });
  expect(valueInWords(receipts, [bill, photo])).toBe("Bill 12/2026.pdf, photo.jpg");
  expect(filesHeld([bill, photo]).map(({ name }) => name)).toEqual([
    "Bill 12/2026.pdf",
    "photo.jpg",
  ]);
});

test("it becomes no other type, and nothing becomes it", () => {
  expect(kindTrouble(receipts, "text", [])).toBe("Only for a new Property");
  expect(kindTrouble(property("note", "text"), "files", [])).toBe("Only for a new Property");
});

test("a View asks for their names and whether there are any, and a Formula counts them", () => {
  const properties = [
    receipts,
    property("count", "formula", { formula: "COUNTA({property:receipts})" }),
    property("names", "formula", { formula: 'TEXTJOIN(" + ",TRUE,{property:receipts})' }),
  ];
  const held: Record<string, RowValues> = { paint: { receipts: [bill, photo] }, wood: {} };
  const rows = ["paint", "wood"].map((row) => ({
    id: row,
    title: row,
    parentId: "b",
    ...untouched,
  }));
  const { setup, valuesOf } = workedOut({
    id: "b",
    name: "Bills",
    setup: { properties },
    others: [],
    valuesOf: (row) => held[row]!,
    pages: () => rows,
    today,
    momentAt,
  });
  expect(valuesOf("paint")).toMatchObject({ count: 2, names: "Bill 12/2026.pdf + photo.jpg" });
  expect(valuesOf("wood")).toMatchObject({ count: 0 });
  const fitting = (filter: View["filters"][number]) => {
    const view = { filters: [filter], match: "all" as const, sorts: [] };
    return rowsOf(rows, { setup, view, valuesOf, today }).map((row) => row.id);
  };
  expect(fitting({ property: "receipts", test: "contains", value: "PHOTO" })).toEqual(["paint"]);
  expect(fitting({ property: "receipts", test: "empty" })).toEqual(["wood"]);
  expect(isSortable(receipts)).toBe(false);
});
