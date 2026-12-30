// CSV files as other programs write them, as tables of input and answer.

import { describe, expect, test } from "vitest";
import { dayIn, daysIn, numbersIn, plainNumber } from "./csv-cells.ts";
import { csvText, readCsv } from "./csv.ts";

const bytes = (...all: number[]) => new Uint8Array(all);
const utf8 = (text: string) => new TextEncoder().encode(text);
const utf16 = (text: string, big = false) =>
  bytes(
    ...[...text].flatMap((letter) => {
      const code = letter.charCodeAt(0);
      const pair = [code & 0xff, code >> 8];
      return big ? pair.toReversed() : pair;
    }),
  );
const words = "Bed;Größe\nKräuter;2 m²\nErdbeeren;3";

describe("the text of", () => {
  test.each<[string, Uint8Array]>([
    ["UTF-8", utf8(words)],
    ["UTF-8 with a mark", utf8(`\uFEFF${words}`)],
    ["UTF-16 with a mark", utf16(`\uFEFF${words}`)],
    ["UTF-16 the other way around", utf16(`\uFEFF${words}`, true)],
    ["UTF-16 without a mark", utf16(words)],
    ["UTF-16 without one, the other way around", utf16(words, true)],
    ["Windows-1252", bytes(...[...words].map((letter) => letter.charCodeAt(0)))],
  ])("%s", (_, file) => expect(csvText(file)).toEqual({ text: words }));

  test("Windows-1252 has its own signs", () =>
    expect(csvText(bytes(0x80, 0x20, 0x96, 0x20, 0x39))).toEqual({ text: "€ – 9" }));

  test.each<[string, Uint8Array, RegExp]>([
    ["an Excel file", bytes(0x50, 0x4b, 3, 4, 0, 0), /Save it as CSV/],
    ["an old Excel file", bytes(0xd0, 0xcf, 0x11, 0xe0), /Save it as CSV/],
    ["a picture", bytes(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13), /holds no text/],
    ["nothing", bytes(), /nothing in this file/],
    ["spaces", utf8(" \n \n"), /nothing in this file/],
  ])("%s is none", (_, file, why) =>
    expect(csvText(file)).toEqual({ trouble: expect.stringMatching(why) as string }),
  );
});

const read = (text: string, asked?: Parameters<typeof readCsv>[1]) => {
  const { names, rows, namesIn } = readCsv(text, asked);
  return { names, namesIn, rows: rows.map(({ cells }) => cells.join("|")) };
};

describe("a table with", () => {
  const beds = { names: ["Bed", "Size"], namesIn: 1, rows: ["Herbs|2", "Beans|3"] };
  test.each<[string, string, ReturnType<typeof read>]>([
    ["commas", "Bed,Size\nHerbs,2\nBeans,3", beds],
    ["semicolons", "Bed;Size\r\nHerbs;2\r\nBeans;3\r\n", beds],
    ["tabs", "Bed\tSize\rHerbs\t2\rBeans\t3", beds],
    ["bars", "Bed|Size\nHerbs|2\nBeans|3", beds],
    [
      "decimals after a comma, between semicolons",
      "Bed;Size\nHerbs;2,5\nBeans;3,5",
      { ...beds, rows: ["Herbs|2,5", "Beans|3,5"] },
    ],
    [
      "the delimiter said first, as Excel does",
      "sep=;\nBed;Size\nHerbs;2\nBeans;3",
      { ...beds, namesIn: 2 },
    ],
    ["quotes", '"Bed","Size"\n"Herbs","2"\n"Beans",3', beds],
    [
      "quotes around the delimiter, quotes and new lines",
      'Bed,Says\nHerbs,"a, ""b""\nc"\nBeans,d',
      { names: ["Bed", "Says"], namesIn: 1, rows: ['Herbs|a, "b"\nc', "Beans|d"] },
    ],
    [
      "lines above the names",
      "Garden plan\nMade on;1.2.2026\n\nBed;Size;Who\nHerbs;2;Kim\nBeans;3;Robin\nPeas;4;Kim",
      {
        names: ["Bed", "Size", "Who"],
        namesIn: 4,
        rows: ["Herbs|2|Kim", "Beans|3|Robin", "Peas|4|Kim"],
      },
    ],
    [
      "lines above, filled up with semicolons",
      "Garden;;;\nYear;2026;;\nBed;Size;Who;Day\nHerbs;2;Kim;1.2.2026",
      { names: ["Bed", "Size", "Who", "Day"], namesIn: 3, rows: ["Herbs|2|Kim|1.2.2026"] },
    ],
    [
      "no names",
      "Herbs,2\nBeans,3",
      { names: ["Column 1", "Column 2"], namesIn: null, rows: ["Herbs|2", "Beans|3"] },
    ],
    ["one column", "Bed\nHerbs\nBeans", { names: ["Bed"], namesIn: 1, rows: ["Herbs", "Beans"] }],
    [
      "names that are empty or the same",
      "Bed,,Bed\nHerbs,2,x",
      { names: ["Bed", "Column 2", "Bed 2"], namesIn: 1, rows: ["Herbs|2|x"] },
    ],
    [
      "rows that are shorter or longer",
      "Bed,Size\nHerbs\nBeans,3,Kim\nPeas,4\nCorn,5",
      {
        names: ["Bed", "Size", "Column 3"],
        namesIn: 1,
        rows: ["Herbs||", "Beans|3|Kim", "Peas|4|", "Corn|5|"],
      },
    ],
    ["empty rows", "Bed,Size\n\nHerbs,2\n,\nBeans,3\n\n", beds],
  ])("%s", (_, text, table) => expect(read(text)).toEqual(table));

  test("what someone knows better", () => {
    expect(read("a;b,c\nd;e,f", { delimiter: "," }).names).toEqual(["a;b", "c"]);
    expect(read("Herbs,2\nBeans,3", { namesIn: 1 })).toEqual({
      names: ["Herbs", "2"],
      namesIn: 1,
      rows: ["Beans|3"],
    });
    expect(read("Bed,Size\nHerbs,2", { namesIn: null }).rows).toEqual(["Bed|Size", "Herbs|2"]);
  });

  test("each row knows its line", () => {
    const { rows } = readCsv('Bed,Says\nHerbs,"a\nb"\n\nBeans,c');
    expect(rows.map(({ line }) => line)).toEqual([2, 5]);
  });
});

describe("numbers", () => {
  test.each<[string, "comma" | "point" | undefined, string | null]>([
    ["1.234,56", "comma", "1234.56"],
    ["1,234.56", "point", "1234.56"],
    ["1.234,56", "point", null],
    ["1.234", "comma", "1234"],
    ["1.234", "point", "1.234"],
    ["1.234", undefined, null],
    ["1.234.567", "comma", "1234567"],
    ["12", undefined, "12"],
    ["-12,50 €", "comma", "-12.50"],
    ["€ 12.50", "point", "12.50"],
    ["12,50 EUR", "comma", "12.50"],
    ["12,50-", "comma", "-12.50"],
    ["(12.50)", "point", "-12.50"],
    ["− 12,50", "comma", "-12.50"],
    ["1 234,50", "comma", "1234.50"],
    ["1’234.50", "point", "1234.50"],
    ["15 %", undefined, "15 %"],
    ["1.2e3", "point", "1.2e3"],
    ["1.2.2026", "comma", null],
    ["twelve", "comma", null],
    ["12 beds", "point", null],
  ])("%s with a %s is %s", (cell, way, plain) => expect(plainNumber(cell, way)).toBe(plain));

  test.each<[string[], ReturnType<typeof numbersIn>]>([
    [["12", "1.234"], { way: undefined, unsure: "1.234" }],
    [["1.234", "0,5"], { way: "comma", unsure: undefined }],
    [["1,234", "1.5"], { way: "point", unsure: undefined }],
    [["0.125"], { way: "point", unsure: undefined }],
    [["12", "13"], { way: undefined, unsure: undefined }],
    [["1,5", "2,5", "3.5"], { way: "comma", unsure: undefined }],
  ])("%j together", (cells, said) => expect(numbersIn(cells)).toEqual(said));
});

describe("days", () => {
  test.each<[string, "day" | "month" | undefined, string | null]>([
    ["2026-12-28", undefined, "2026-12-28"],
    ["2026/2/3", undefined, "2026-02-03"],
    ["2026-12-28T14:03:00Z", undefined, "2026-12-28"],
    ["28.12.2026", undefined, "2026-12-28"],
    ["3.4.26", "month", "2026-04-03"],
    ["28.12.2026 14:03", undefined, "2026-12-28"],
    ["03/04/2026", "day", "2026-04-03"],
    ["03/04/2026", "month", "2026-03-04"],
    ["03/04/2026", undefined, null],
    ["03/03/2026", undefined, "2026-03-03"],
    ["3/4/99", "day", "1999-04-03"],
    ["20261228", undefined, "2026-12-28"],
    ["28 Dec 2026", undefined, "2026-12-28"],
    ["28 Dec", undefined, null],
    ["31.2.2026", undefined, null],
    ["soon", undefined, null],
  ])("%s with the %s first is %s", (cell, first, day) =>
    expect(dayIn(cell, first, "2026-12-30")).toBe(day),
  );

  test.each<[string[], ReturnType<typeof daysIn>]>([
    [["03/04/2026", "28/04/2026"], { way: "day", unsure: undefined }],
    [["03/04/2026", "04/28/2026"], { way: "month", unsure: undefined }],
    [["03/03/2026", "03/04/2026"], { way: undefined, unsure: "03/04/2026" }],
    [["28.12.2026", "2026-12-28"], { way: undefined, unsure: undefined }],
  ])("%j together", (cells, said) => expect(daysIn(cells)).toEqual(said));
});
