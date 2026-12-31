// A plain table read as names and rows of words.

import { expect, test } from "vitest";
import { readPage } from "./format.ts";
import { rowsInTable } from "./table-rows.ts";

type Json = { type: string; [key: string]: unknown };
const cell = (type: string, lines: Json[][], attrs = {}): Json => ({
  type,
  attrs,
  content: lines.map((content) => ({ type: "paragraph", content })),
});
const text = (words: string, href?: string, bold = false): Json => ({
  type: "text",
  text: words,
  marks: [
    ...(href ? [{ type: "link", attrs: { href } }] : []),
    ...(bold ? [{ type: "bold" }] : []),
  ],
});
const read = (...rows: Json[][]) => {
  const content = rows.map((cells) => ({ type: "tableRow", content: cells }));
  const doc = readPage({ type: "doc", content: [{ type: "table", content }] } as never);
  return rowsInTable(doc.firstChild!, () => "Beans");
};

test("the first row names the columns, and lines of a cell follow each other", () => {
  expect(
    read(
      [cell("tableHeader", [[text("Bed")]]), cell("tableHeader", [[]])],
      [cell("tableCell", [[text("North ")], [text("shady")]]), cell("tableCell", [[]])],
    ),
  ).toEqual({ names: ["Bed", ""], rows: [["North shady", ""]] });
});

test("without a row of names all are rows", () => {
  expect(read([cell("tableCell", [[text("North")]])])).toEqual({ names: [""], rows: [["North"]] });
});

test("a link says where it leads, once, and a Page its title", () => {
  const shop = "https://shop.example/peas";
  expect(
    read([
      cell("tableCell", [[text("The "), text("shop", shop), text(" one", shop, true), text("!")]]),
      cell("tableCell", [[text(shop, shop)]]),
      cell("tableCell", [[text("See "), { type: "pageLink", attrs: { id: crypto.randomUUID() } }]]),
    ]).rows,
  ).toEqual([[`The shop one (${shop})!`, shop, "See Beans"]]);
});

test("a cell over several columns and rows is in the first of them", () => {
  expect(
    read(
      [
        cell("tableCell", [[text("a")]], { colspan: 2, rowspan: 2 }),
        cell("tableCell", [[text("b")]]),
      ],
      [cell("tableCell", [[text("c")]])],
    ).rows,
  ).toEqual([
    ["a", "", "b"],
    ["", "", "c"],
  ]);
});
