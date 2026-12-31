// What an import makes of a file, as tables of input and answer.

import type { CsvPicks, CsvTarget, Property } from "@loom/contract";
import { describe, expect, test } from "vitest";
import { readCsv } from "./csv.ts";
import { csvPlan, guessedTargets, newForColumn, planForTable, type RowsThere } from "./imports.ts";

const property = (id: string, type: Property["type"], more: Partial<Property> = {}): Property => ({
  id,
  position: 0,
  name: id[0]!.toUpperCase() + id.slice(1),
  type,
  deleted: false,
  ...more,
});
const option = (name: string, position: number) => ({
  id: `${name} id`,
  name,
  position,
  deleted: false,
});
const size = property("size", "number");
const sown = property("sown", "date");
const kind = property("kind", "choice", { options: [option("Herbs", 0), option("Roots", 1)] });
const tags = property("tags", "tags", { options: [option("Dry", 0)] });
const stage = property("stage", "status", {
  options: [
    { ...option("To do", 0), part: "todo" },
    { ...option("Done", 1), part: "done" },
  ],
});
const dry = property("dry", "checkbox");
const links = property("links", "pages");
const setup = { properties: [size, sown, kind, tags, stage, dry, links] };
const empty = { properties: [] };
const today = "2026-12-30";

const plan = (
  text: string,
  picks: CsvPicks = {},
  { of = setup, there = [] }: { of?: { properties: Property[] }; there?: RowsThere[] } = {},
) => csvPlan(readCsv(text), picks, { setup: of, there, today });
const titles = (made: ReturnType<typeof plan>) => made.rows.map(({ title }) => title);

const said = (target: CsvTarget) =>
  target === null || target === "title"
    ? target
    : "new" in target
      ? `${target.new.name} (${target.new.type})`
      : target.property;

const row = (title: string, values: RowsThere["values"]): RowsThere => ({ title, values });

describe("a new Property for", () => {
  test.each<[string, string[], object]>([
    ["amounts", ["1,5", "2"], { type: "number" }],
    ["money", ["1,50 €", ""], { type: "number", look: "euro" }],
    ["shares", ["15%", "3%"], { type: "number", look: "percent" }],
    ["codes", ["00412", "00413"], { type: "text" }],
    ["days", ["1.2.2026", "2026-03-04"], { type: "date" }],
    ["ticks", ["yes", "no"], { type: "checkbox" }],
    ["addresses", ["https://garden.example/a"], { type: "web" }],
    [
      "a few words again and again",
      ["Dry", "Wet", "Dry", "Dry", "Wet", "Wet", "Dry", "Dry"],
      { type: "choice" },
    ],
    ["words", ["Dry", "Wet"], { type: "text" }],
    ["nothing", ["", ""], { type: "text" }],
  ])("%s", (_, cells, made) => {
    const table = readCsv(["A;B", ...cells.map((cell) => `x;${cell}`)].join("\n"), { namesIn: 1 });
    // One whose cells are all empty is still a column.
    expect(newForColumn(table, Math.min(1, table.names.length - 1), empty)).toEqual({
      name: "B",
      ...made,
    });
  });
});

describe("the columns go", () => {
  test.each<[string, string, { properties: Property[]; titleName?: string }, (string | null)[]]>([
    [
      "to the Properties of their names, and the most telling words to the title",
      "Kind,What,size,Links,Note\nHerbs,Mint,2,a,b\nHerbs,Dill,3,a,b",
      setup,
      ["kind", "title", "size", null, null],
    ],
    ["to the title by its name", "What,Title,Size\nMint,A,2", setup, [null, "title", "size"]],
    [
      "to the title by the name it was given, and else by its plain one",
      "Title,Plant,Size\nA,Mint,2",
      { ...setup, titleName: "Plant" },
      [null, "title", "size"],
    ],
    [
      "to a title of another name by the plain one",
      "What,Title\nMint,A",
      { ...setup, titleName: "Plant" },
      [null, "title"],
    ],
    [
      "to new Properties where there are none",
      "What,Size,Sown\nMint,2,1.2.2026",
      empty,
      ["title", "Size (number)", "Sown (date)"],
    ],
    [
      "nowhere when they are only like one that is deleted",
      "What,Size\nMint,2",
      {
        properties: [{ ...size, deleted: true }, kind],
      },
      ["title", null],
    ],
  ])("%s", (_, text, of, to) => {
    expect(guessedTargets(readCsv(text), of).map(said)).toEqual(to);
  });
});

describe("a cell becomes", () => {
  test.each<[string, string, unknown]>([
    ["Size", "1.234,5", 1234.5],
    ["Size", "many", "This isn't a number."],
    ["Sown", "1.2.2026", "2026-02-01"],
    ["Sown", "soon", "This isn't a day."],
    ["Kind", "herbs", "Herbs"],
    ["Kind", "Fruit", "Fruit"],
    ["Tags", "dry, Tall", ["Dry", "Tall"]],
    ["Stage", "done", "Done"],
    ["Stage", "Lost", "There is no such status."],
    ["Dry", "ja", true],
    ["Dry", "no", null],
    ["Dry", "maybe", "This is neither yes nor no."],
    ["Size", "", null],
  ])("%s: %s", (name, cell, becomes) => {
    const { rows, misfits } = plan(`What;${name}\nMint;${cell}\nDill;`);
    expect(misfits[0]?.trouble ?? rows[0]!.values[0]).toEqual(becomes);
  });

  test("a new choice is one, however it is written", () => {
    const { rows } = plan("What,Kind\nA,Fruit\nB,fruit\nC,FRUIT");
    expect(rows.map(({ values }) => values[0])).toEqual(["Fruit", "Fruit", "Fruit"]);
  });
});

describe("what doesn't fit", () => {
  const text = "What,Size\nMint,2\nDill,many\nPeas,4";
  test("is empty and named by its line", () => {
    const made = plan(text);
    expect(titles(made)).toEqual(["Mint", "Dill", "Peas"]);
    expect(made.misfits).toEqual([
      { line: 3, column: 1, cell: "many", trouble: "This isn't a number." },
    ]);
  });
  test("or its row is left out", () => {
    const made = plan(text, { misfits: "leave-out" });
    expect([titles(made), made.leftOut]).toEqual([["Mint", "Peas"], 1]);
  });
});

describe("it asks", () => {
  test.each<[string, string, CsvPicks, object[]]>([
    ["what a point means", "What;Size\nMint;1.234", {}, [{ asks: "numbers", example: "1.234" }]],
    ["nothing it was told", "What;Size\nMint;1.234", { numbers: "comma" }, []],
    ["nothing another column says", "What;Size;Other\nMint;1.234;2,5", {}, []],
    ["nothing about what goes nowhere", "What;Weight\nMint;1.234", {}, []],
    [
      "which comes first in a day",
      "What,Sown\nMint,03/04/2026",
      {},
      [{ asks: "days", example: "03/04/2026" }],
    ],
    ["nothing when one day makes it plain", "What,Sown\nMint,03/04/2026\nDill,28/04/2026", {}, []],
  ])("%s", (_, text, picks, questions) => expect(plan(text, picks).questions).toEqual(questions));
});

describe("rows that are there already", () => {
  const text = "What,Size,Kind\nMint,2,Herbs\nMint,2,Herbs\nBeet,3,Roots";
  const mint = row("Mint", { size: 2, kind: "Herbs id" });
  test.each<[string, RowsThere[], CsvPicks, string[]]>([
    ["none", [], {}, ["Mint", "Mint", "Beet"]],
    ["one of two that are the same", [mint], {}, ["Mint", "Beet"]],
    ["all of them", [mint, mint, row("Beet", { size: 3, kind: "Roots id" })], {}, []],
    [
      "one with more than the file says",
      [row("Beet", { size: 3, kind: "Roots id", dry: true })],
      {},
      ["Mint", "Mint"],
    ],
    [
      "one that differs",
      [row("Beet", { size: 4, kind: "Roots id" })],
      {},
      ["Mint", "Mint", "Beet"],
    ],
    [
      "one that differs where nobody compares",
      [row("Beet", { size: 4 })],
      { sameBy: [0] },
      ["Mint", "Mint"],
    ],
    ["any, where no column is marked", [mint], { sameBy: [] }, ["Mint", "Mint", "Beet"]],
  ])("%s", (_, there, picks, made) => expect(titles(plan(text, picks, { there }))).toEqual(made));

  test("one without a status has the first", () => {
    const there = [row("Mint", { stage: "To do id" })];
    expect(titles(plan("What,Stage\nMint,\nDill,Done", {}, { there }))).toEqual(["Dill"]);
  });
  test("a file whose misfits were left empty adds nothing the second time", () => {
    const there = [row("Mint", {})];
    expect(titles(plan("What,Size\nMint,many", {}, { there }))).toEqual([]);
  });
});

describe("it can't be done", () => {
  test.each<[string, string, CsvPicks, RegExp]>([
    ["without rows", "What,Size", { namesIn: 1 }, /no rows under/],
    ["when nothing goes anywhere", "What,Size\nMint,2", { columns: [null, null] }, /No column/],
    [
      "with a second Status",
      "What,Now\nMint,Done",
      { columns: ["title", { new: { name: "Now", type: "status" } }] },
      /only one Status/,
    ],
    [
      "with too many rows",
      ["What", ...Array.from({ length: 5001 }, (_, at) => `x${at}`)].join("\n"),
      {},
      /5,001 rows.*5,000/,
    ],
  ])("%s", (_, text, picks, why) => expect(plan(text, picks).trouble).toMatch(why));
});

const made = (names: string[], ...rows: string[][]) => {
  const { titleName, targets, rows: all, trouble } = planForTable({ names, rows }, today);
  return {
    titleName,
    columns: targets.map(said),
    rows: all.map(({ title, values }) => [title, ...values]),
    trouble,
  };
};

describe("a Database made of a plain table", () => {
  test("has the first column as its titles, and a type for what is of one type alone", () => {
    expect(
      made(
        ["Bed", "Size", "Sown", "Dry"],
        ["North", "4", "2026-03-01", "yes"],
        ["", "", "", ""],
        ["South", "2,5", "", "no"],
      ),
    ).toEqual({
      titleName: "Bed",
      columns: ["title", "Size (number)", "Sown (date)", "Dry (checkbox)"],
      rows: [
        ["North", 4, "2026-03-01", true],
        ["South", 2.5, null, null],
      ],
      trouble: null,
    });
  });

  test("keeps as text what can be read in two ways, or isn't all of one type", () => {
    expect(made(["Bed", "Price", "Due"], ["North", "1.234", "03/04/2026"])).toMatchObject({
      columns: ["title", "Price (text)", "Due (text)"],
      rows: [["North", "1.234", "03/04/2026"]],
    });
    expect(made(["Bed", "Size"], ["North", "4"], ["South", "large"])).toMatchObject({
      columns: ["title", "Size (text)"],
    });
  });

  test("goes past a first column that only counts, and leaves out one with nothing in it", () => {
    expect(made(["No.", "", "Bed"], ["1", "", "North"], ["2", "", "South"])).toMatchObject({
      titleName: "Bed",
      columns: ["No. (number)", "title"],
      rows: [
        ["North", 1],
        ["South", 2],
      ],
    });
  });

  test("names what has no name, and no two alike", () => {
    expect(made(["", "", ""], ["North", "a", "b"])).toMatchObject({
      titleName: undefined,
      columns: ["title", "Column 2 (text)", "Column 3 (text)"],
    });
    expect(made(["Bed", "Note", "note"], ["North", "a", "b"])).toMatchObject({
      columns: ["title", "Note (text)", "note 2 (text)"],
    });
  });
});
