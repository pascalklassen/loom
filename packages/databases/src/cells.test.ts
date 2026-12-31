// Cells on their way out of a table and into one: as text for other programs, and what each
// cell takes of what is pasted into it.

import type { Option, Property, PropertyType, StoredValue } from "@loom/contract";
import { describe, expect, test } from "vitest";
import {
  askedTitle,
  cellsAsText,
  cellsFromText,
  copiedCells,
  emptiedCells,
  givenCells,
  type CellWords,
  type CopiedCells,
} from "./index.ts";

const option = (id: string, name: string, more: Partial<Option> = {}): Option => ({
  id,
  position: Number(id.replace(/\D/g, "")),
  name,
  deleted: false,
  ...more,
});
const property = (id: string, type: PropertyType, more: Partial<Property> = {}): Property => ({
  id,
  position: 0,
  name: id,
  type,
  deleted: false,
  ...more,
});
const title = askedTitle({});
const who = property("who", "text");
const hours = property("hours", "number");
const paid = property("paid", "checkbox");
const due = property("due", "date");
const size = property("size", "choice", { options: [option("s1", "Small"), option("s2", "Big")] });
const tags = property("tags", "tags", {
  options: [option("t1", "Wood"), option("t2", "Oak, old")],
});
const state = property("state", "status", {
  options: [option("d1", "To do", { part: "todo" }), option("d2", "Done", { part: "done" })],
});
const links = property("links", "pages");
const sum = property("sum", "formula", { formula: "" });

const titleOf = () => "Moss";
type Held = Record<string, Record<string, StoredValue>>;
const valueIn =
  (held: Held) =>
  (row: string, { id }: Property) =>
    held[row]?.[id] ?? null;

function pasted(
  source: CellWords | CopiedCells,
  columns: Property[],
  {
    held = {},
    rowIds = ["a", "b", "c"],
    picked = { columns: 1, rows: 1 },
    addsRows = false,
    mayLink = () => true,
    mayRename = () => true,
    mostRows = 1000,
  }: {
    held?: Held;
    rowIds?: string[];
    picked?: { columns: number; rows: number };
    addsRows?: boolean;
    mayLink?: () => boolean;
    mayRename?: (rowId: string) => boolean;
    mostRows?: number;
  } = {},
) {
  const today = "2026-12-28";
  const around = { today, valueOf: valueIn(held), mayLink, mayRename, addsRows, mostRows };
  return givenCells(source, { columns, rowIds, picked }, around);
}

describe("cells as text", () => {
  test.each<[string, CellWords]>([
    [
      "a\tb\nc\td",
      [
        ["a", "b"],
        ["c", "d"],
      ],
    ],
    ["a\r\nb\r\n", [["a"], ["b"]]],
    [
      "a\t\n\tb",
      [
        ["a", ""],
        ["", "b"],
      ],
    ],
    ["a\n\nb\n", [["a"], [""], ["b"]]],
    ['"two\nlines"\t"5"" nails"', [["two\nlines", '5" nails']]],
    ['"Hello" they said\tb', [['"Hello" they said', "b"]]],
    ["one", [["one"]]],
  ])("%j", (text, cells) => {
    expect(cellsFromText(text)).toEqual(cells);
  });

  test("what is written is read again", () => {
    const cells = [
      ["a\tb", 'say "hi"', '"quoted"'],
      ["two\nlines", "", "5"],
    ];
    expect(cellsFromText(cellsAsText(cells))).toEqual(cells);
  });
});

test("words become what each column holds", () => {
  const columns = [title, who, hours, paid, due, size, tags, state];
  const words = [
    ["Fence", " Sasha ", "1.5", "yes", "5 Jan 2027", "small", "Wood, Oak, old", "done"],
  ];
  const { rows, cells, misfits, options } = pasted(words, columns);
  expect(rows).toEqual([
    {
      page: "a",
      title: "Fence",
      values: {
        who: "Sasha",
        hours: 1.5,
        paid: true,
        due: "2027-01-05",
        size: "s1",
        tags: ["t1", "Oak", "old"],
        state: "d2",
      },
    },
  ]);
  expect(options).toEqual([
    { propertyId: "tags", name: "Oak" },
    { propertyId: "tags", name: "old" },
  ]);
  expect({ cells, misfits }).toEqual({ cells: 8, misfits: [] });
});

test("a cell that can't hold it stays as it was, and is told", () => {
  const words = [["soon", "7", "Never", "Moss"]];
  const { rows, misfits, cells } = pasted(words, [hours, sum, state, links]);
  expect(rows).toEqual([]);
  expect(cells).toBe(0);
  expect(misfits.map(({ property: { id }, words: said }) => [id, said])).toEqual([
    ["hours", "soon"],
    ["sum", "7"],
    ["state", "Never"],
    ["links", "Moss"],
  ]);
});

test("an empty cell empties, but no status, and what is there already is no change", () => {
  const held = { a: { who: "Kim", hours: 2, state: "d2" } };
  const { rows, cells } = pasted([["", "2", ""]], [who, hours, state], { held });
  expect(rows).toEqual([{ page: "a", values: { who: null } }]);
  expect(cells).toBe(1);
});

test("a new value of a Choice is made once, however it is written", () => {
  const { rows, options } = pasted([["Huge"], ["huge"], ["Big"]], [size]);
  expect(options).toEqual([{ propertyId: "size", name: "Huge" }]);
  expect(rows.map(({ values }) => values["size"])).toEqual(["Huge", "Huge", "s2"]);
});

test("what is given is repeated over all that is picked where it fits evenly", () => {
  const picked = { columns: 1, rows: 3 };
  const one = pasted([["x"]], [who], { picked });
  expect(one.rows.map(({ page }) => page)).toEqual(["a", "b", "c"]);
  const two = pasted([["x"], ["y"]], [who], { picked });
  expect(two.rows.map(({ values }) => values["who"])).toEqual(["x", "y"]);
});

test("what goes past the table makes rows, or is counted", () => {
  const words = [
    ["Beans", "3", "!"],
    ["Peas", "4", ""],
    ["", "", ""],
  ];
  const last = { rowIds: ["c"] };
  expect(pasted(words, [title, hours], { ...last, addsRows: true })).toMatchObject({
    rows: [{ page: "c", title: "Beans", values: { hours: 3 } }],
    added: [{ title: "Peas", values: { hours: 4 } }],
    cells: 2,
    outside: 1,
  });
  expect(pasted(words, [title, hours], last)).toMatchObject({ added: [], outside: 3 });
  expect(pasted(words, [title, hours], { mostRows: 1 })).toMatchObject({ cells: 2, outside: 3 });
});

describe("copied in Loom", () => {
  const held: Held = {
    a: { who: "Kim", hours: 0.125, due: "2027-01-05T14:30", tags: ["t2"], links: ["p1"] },
    b: { hours: 7 },
  };
  const euros = { ...hours, look: "euro" as const, decimals: 0 };
  const copy = (columns: Property[], rowIds = ["a"]) =>
    copiedCells(columns, rowIds, { valueOf: valueIn(held), titleOf });

  test("a value comes as it is, with its time, its decimals and a comma in its name", () => {
    const columns = [due, euros, tags, links];
    const { rows, options } = pasted(copy(columns), columns, { rowIds: ["c"] });
    expect(rows[0]!.values).toEqual({
      due: "2027-01-05T14:30",
      hours: 0.125,
      tags: ["t2"],
      links: ["p1"],
    });
    expect(options).toEqual([]);
  });

  test("into another kind of column it goes by its words", () => {
    const { rows } = pasted(copy([links, tags, who]), [who, size, tags], { rowIds: ["c"] });
    expect(rows[0]!.values).toEqual({ who: "Moss", size: "Oak, old", tags: ["Kim"] });
  });

  test("no Page is linked that the column can't link to", () => {
    const { rows, misfits } = pasted(copy([links]), [links], {
      rowIds: ["c"],
      mayLink: () => false,
    });
    expect(rows).toEqual([]);
    expect(misfits).toMatchObject([{ words: "Moss" }]);
  });

  test("other programs get all of a value", () => {
    const words = copy([euros, due, links]).rows[0]!.map((cell) => cell.words);
    expect(words).toEqual(["€0.125", "5 Jan 2027, 14:30", "Moss"]);
  });
});

test("emptying leaves titles, statuses and what is worked out", () => {
  const held = { a: { who: "Kim", state: "d2", paid: true }, b: { state: "d1" } };
  const columns = [title, who, state, paid, sum];
  expect(emptiedCells(columns, ["a", "b"], valueIn(held))).toEqual([
    { page: "a", values: { who: null, paid: null } },
  ]);
});

test("a locked row keeps its title and takes the values", () => {
  const { rows, misfits } = pasted(
    [
      ["Fence", "Kim"],
      ["Gate", "Robin"],
    ],
    [title, who],
    {
      mayRename: (rowId) => rowId !== "a",
    },
  );
  expect(rows).toEqual([
    { page: "a", values: { who: "Kim" } },
    { page: "b", title: "Gate", values: { who: "Robin" } },
  ]);
  expect(misfits.map(({ words }) => words)).toEqual(["Fence"]);
});

test("when a row was made is copied into a Date, and nothing is pasted over it", () => {
  const made = property("made", "created");
  const from = { valueOf: valueIn({ a: { made: "2027-01-05T09:00" } }), titleOf };
  const cells = copiedCells([made], ["a"], from);
  expect(pasted(cells, [due], { rowIds: ["b"] }).rows).toEqual([
    { page: "b", values: { due: "2027-01-05T09:00" } },
  ]);
  const over = pasted(cells, [made], { rowIds: ["b"] });
  expect(over.rows).toEqual([]);
  expect(over.misfits).toHaveLength(1);
  expect(emptiedCells([made], ["a"], from.valueOf)).toEqual([]);
});
