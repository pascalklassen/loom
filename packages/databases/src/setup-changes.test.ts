// Two setups of a Database and what leads from one to the other: as single changes,
// and in the words a Version says them with.

import type { DatabaseSetup, Option, Property, SetupEdit, View } from "@loom/contract";
import { expect, test } from "vitest";
import {
  formulasAmong,
  heldInWords,
  newView,
  setupChanges,
  setupChangesInWords,
  viewInALine,
  viewInWords,
  withSetupEdit,
} from "./index.ts";

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
const option = (number: number, name: string, more: Partial<Option> = {}): Option => ({
  id: id(number),
  position: number,
  name,
  deleted: false,
  ...more,
});
const property = (
  number: number,
  name: string,
  type: Property["type"],
  more: Partial<Property> = {},
): Property => ({ id: id(number), position: number, name, type, deleted: false, ...more });

const price = property(1, "Price", "number");
const size = property(2, "Size", "choice", {
  options: [option(21, "Small"), option(22, "Large")],
});
const state = property(3, "State", "status", {
  options: [
    option(31, "To do", { part: "todo" }),
    option(32, "Under way", { part: "doing" }),
    option(33, "Done", { part: "done" }),
    option(34, "Dropped", { part: "done" }),
  ],
});
const spec = property(4, "Spec", "pages");
const due = property(5, "Due", "date");
const all = [price, size, state, spec];
const shown = all.map((each) => each.id);
const table = newView({ name: "Table", shown }, 0, id(91));
const open = newView({ name: "Open", shown: [state.id] }, 1, id(92));
const plain: DatabaseSetup = { properties: all, views: [table, open] };

const withProperties = (...properties: Property[]): DatabaseSetup => ({ ...plain, properties });
const having = (of: Property, more: Partial<Property>): DatabaseSetup =>
  withProperties(...all.map((each) => (each === of ? { ...of, ...more } : each)));
const viewed = (more: Partial<View>): DatabaseSetup => ({
  ...plain,
  views: [{ ...table, ...more }, open],
});
const titleOf = (pageId: string) => (pageId === id(99) ? "Tasks" : "Deleted Page");
const [small, large] = size.options!;

const cases: [what: string, now: DatabaseSetup, words: string[]][] = [
  ["nothing", plain, []],
  [
    "a new Property, which shows in a View",
    {
      properties: [...all, property(5, "Due", "date")],
      views: [{ ...table, shown: [...shown, id(5)] }, open],
    },
    ["Added Due"],
  ],
  [
    "what a Button sets",
    having(price, { sets: [{ property: state.id, to: id(33) }] }),
    ["Changed what Price sets"],
  ],
  [
    "a Template for every new row",
    { ...plain, everyTemplate: id(99) },
    ["Every new row starts from the Template “Tasks”"],
  ],
  ["another name", having(price, { name: "Cost" }), ["Renamed Price to Cost"]],
  [
    "another type, and what is kept of the old one",
    {
      properties: [
        { ...price, type: "text" },
        property(1.5, "Price (Number)", "number", { id: id(6), deleted: true }),
        size,
        state,
        spec,
      ],
      views: [{ ...table, shown: shown.toSpliced(1, 0, id(6)) }, open],
    },
    ["Changed Price to Text", "Kept the old values in the Trash, as Price (Number)"],
  ],
  ["one in the Trash", having(price, { deleted: true }), ["Deleted Price"]],
  ["one that is gone", withProperties(size, state, spec), ["Deleted Price"]],
  [
    "a look with decimals, once",
    having(price, { look: "euro", decimals: 2 }),
    ["Changed how Price looks"],
  ],
  ["hidden", having(price, { hidden: true }), ["Hid Price on the pages of rows"]],
  [
    "another type of one that stays hidden",
    having(price, { hidden: true, type: "text" }),
    ["Hid Price on the pages of rows", "Changed Price to Text"],
  ],
  [
    "limits",
    having(spec, { linksTo: id(99), single: true }),
    ["Spec links only to Tasks", "Spec links to one Page"],
  ],
  [
    "values",
    having(size, {
      options: [
        { ...small!, name: "Tiny" },
        { ...large!, deleted: true },
      ],
    }),
    ["Renamed Small to Tiny in Size", "Deleted Large from Size"],
  ],
  [
    "values in another order, once",
    having(size, { options: [{ ...small!, position: 30 }, large!, option(23, "Huge")] }),
    ["Added Huge to Size", "Put the values of Size in order"],
  ],
  [
    "a status in another part, where it has another place",
    having(state, {
      options: state.options!.map((each) =>
        each.id === id(34) ? { ...each, part: "todo", position: 9 } : each,
      ),
    }),
    ["Moved Dropped to To do in State"],
  ],
  [
    "one that came and went",
    { ...plain, properties: [...all, property(5, "Due", "date", { deleted: true })] },
    [],
  ],
  [
    "Views that come and go",
    { ...plain, views: [table, newView({ name: "Late", shown }, 5, id(93))] },
    ["Added the View “Late”", "Deleted the View “Open”"],
  ],
  ["a View's name", viewed({ name: "Everything" }), ["Renamed the View “Table” to “Everything”"]],
  [
    "Views in another order",
    { ...plain, views: [{ ...open, position: -1 }, table] },
    ["Put the Views in order"],
  ],
  [
    "a filter with its match, once",
    viewed({ match: "any", filters: [{ property: price.id, test: "empty" }] }),
    ["Changed the filter of “Table”"],
  ],
  [
    "a sorting",
    viewed({ sorts: [{ property: price.id, down: true }] }),
    ["Changed the sorting of “Table”"],
  ],
  [
    "what a View shows",
    viewed({ shown: [size.id, price.id] }),
    ["Changed which Properties “Table” shows"],
  ],
  [
    "only a width",
    viewed({ widths: { title: 300 } }),
    ["Changed how wide the columns of “Table” are"],
  ],
  [
    "only a column that wraps",
    viewed({ wrapped: ["title"] }),
    ["Changed which columns of “Table” wrap their text"],
  ],
  [
    "a width beside something else, which isn't worth a line",
    viewed({ widths: { title: 300 }, name: "Everything" }),
    ["Renamed the View “Table” to “Everything”"],
  ],
  [
    "a table that is a board now",
    viewed({ layout: "board", by: state.id }),
    ["Made “Table” a board", "“Table” takes its columns from State"],
  ],
  ["only what is folded", viewed({ folded: ["done"] }), ["Changed what is folded in “Table”"]],
  [
    "a folded column beside something else, which isn't worth a line",
    viewed({ folded: ["done"], name: "Everything" }),
    ["Renamed the View “Table” to “Everything”"],
  ],
];

const inWords = (from: DatabaseSetup, to: DatabaseSetup) => setupChangesInWords(from, to, titleOf);

test("the mark of the due date, which goes along with its Date without a word", () => {
  const dated = withProperties(...all, due);
  const marked: DatabaseSetup = { ...dated, dueDate: due.id };
  expect(inWords(dated, marked)).toEqual(["Made Due the due date"]);
  expect(inWords(marked, dated)).toEqual(["Due is no longer the due date"]);
  expect(inWords(plain, marked)).toEqual(["Added Due", "Made Due the due date"]);
  expect(inWords(marked, plain)).toEqual(["Deleted Due"]);
  for (const [from, to] of [
    [dated, marked],
    [marked, dated],
  ] as const) {
    expect(setupChanges(from, to).reduce<DatabaseSetup | null>(withSetupEdit, from)).toEqual(to);
  }
});

test("another name for the rows' titles", () => {
  const books: DatabaseSetup = { ...plain, titleName: "Book" };
  const novels: DatabaseSetup = { ...plain, titleName: "Novel" };
  expect(inWords(plain, books)).toEqual(["Renamed Title to Book"]);
  expect(inWords(books, novels)).toEqual(["Renamed Book to Novel"]);
  expect(inWords(novels, plain)).toEqual(["Renamed Novel to Title"]);
  for (const [from, to] of [
    [plain, books],
    [books, novels],
    [novels, plain],
  ] as const) {
    expect(setupChanges(from, to).reduce<DatabaseSetup | null>(withSetupEdit, from)).toEqual(to);
  }
});

test("what Quick note asks for", () => {
  const picked: DatabaseSetup = { ...plain, quickEntry: all.slice(0, 2).map((each) => each.id) };
  const none: DatabaseSetup = { ...plain, quickEntry: [] };
  for (const [from, to] of [
    [plain, picked],
    [picked, none],
    [none, plain],
  ] as const) {
    expect(inWords(from, to)).toEqual(["Changed what Quick note asks for"]);
    expect(setupChanges(from, to).reduce<DatabaseSetup | null>(withSetupEdit, from)).toEqual(to);
  }
  expect(inWords(picked, { ...picked, quickEntry: [...picked.quickEntry!] })).toEqual([]);
});

test.each(cases)("in words: %s", (_, now, words) => {
  expect(setupChangesInWords(plain, now, titleOf)).toEqual(words);
});

test("all that a Version changed has its widths too, whatever else it changed", () => {
  const now = viewed({ widths: { title: 300 }, name: "Everything" });
  expect(setupChangesInWords(plain, now, titleOf, { whole: true })).toEqual([
    "Renamed the View “Table” to “Everything”",
    "Changed how wide the columns of “Everything” are",
  ]);
});

test("a Page that became a Database, or is a plain one again", () => {
  const made = { ...plain, properties: [price] };
  expect(setupChangesInWords(undefined, made, titleOf)).toEqual([
    "Made it a Database",
    "Added Price",
  ]);
  expect(setupChangesInWords(plain, undefined, titleOf)).toEqual(["Made it a plain Page again"]);
  expect(setupChangesInWords(undefined, undefined, titleOf)).toEqual([]);
});

/** What of a setup counts, in order. */
const there = (setup: DatabaseSetup) => ({
  properties: setup.properties
    .filter((each) => !each.deleted)
    .map((each) => ({ ...each, options: each.options?.filter(({ deleted }) => !deleted) }))
    .toSorted((a, b) => a.position - b.position),
  views: setup.views.toSorted((a, b) => a.position - b.position),
});

test.each(cases)("its single changes, made one after the other, lead there: %s", (_, now) => {
  const led = setupChanges(plain, now).reduce<DatabaseSetup | null>(withSetupEdit, plain)!;
  expect(there(led)).toEqual(there(now));
});

const madeAs = (to: DatabaseSetup | null): SetupEdit => ({
  type: "setup",
  of: "database",
  id: id(100),
  field: "there",
  to,
  before: null,
});

test("a setup before anyone made it, and one that is taken away", () => {
  expect(withSetupEdit(null, madeAs(plain))).toEqual(plain);
  expect(withSetupEdit(plain, madeAs(null))).toBeNull();
});

test.each<[Property, string]>([
  [size, "Small, Large"],
  [{ ...size, options: [small!, { ...large!, deleted: true }] }, "Small"],
  [{ ...size, options: [] }, "No values yet"],
  [state, "To do: To do; In progress: Under way; Done: Done, Dropped"],
  [price, ""],
  [{ ...price, look: "euro", decimals: 0 }, "Euro, no decimals"],
  [{ ...price, look: "percent" }, "Percent"],
  [{ ...price, decimals: 1 }, "1 decimal"],
  [spec, "Any Page"],
  [{ ...spec, linksTo: id(99), single: true }, "Only one Page from Tasks"],
  [{ ...spec, linksTo: id(99) }, "Pages from Tasks"],
  [{ ...spec, single: true }, "Only one Page"],
  [property(6, "Go", "button"), "Sets nothing yet"],
  [
    property(6, "Go", "button", {
      sets: [
        { property: price.id, to: 3 },
        { property: state.id, to: id(33) },
      ],
    }),
    "Sets Price to 3 and State to Done",
  ],
])("what a Property holds, in words", (each, words) => {
  expect(heldInWords(each, titleOf, formulasAmong([]), plain.properties)).toBe(words);
});

test("what a View shows, in words", () => {
  expect(viewInWords(plain, table)).toEqual({
    layout: "Table",
    rows: "Every row",
    order: "In the order by hand",
    shown: "Price, Size, State, Spec",
    colours: "",
  });
  const asked: View = {
    ...open,
    match: "any",
    filters: [
      { property: state.id, test: "not", value: "done" },
      { property: size.id, test: "is", value: large!.id },
    ],
    sorts: [
      { property: price.id, down: true },
      { property: state.id, down: false },
    ],
    shown: [],
    colours: [
      { property: price.id, test: "more-than", value: 5, colour: "red" },
      { property: size.id, test: "is", value: large!.id, colour: "faint" },
    ],
  };
  expect(viewInWords(plain, asked)).toEqual({
    layout: "Table",
    rows: "Where State is not any under Done or Size is Large",
    order: "By Price, largest first, then by State, in its own order",
    shown: "Only the title",
    colours: "Red where Price is more than 5, Faint where Size is Large",
  });
  const board: View = { ...asked, layout: "board", by: state.id, folded: ["none", "done", id(33)] };
  expect(viewInWords(plain, board).layout).toBe("Board by State, folded: No State, Done");
  expect(viewInALine(plain, board)).toBe(
    "Board by State, rows where State is not any under Done or Size is Large, sorted by Price, then State",
  );
  expect(viewInWords(withProperties(size), board).layout).toBe("Board");
  // What named something that is gone counted for nothing then either.
  expect(viewInWords(withProperties(size, state), asked)).toMatchObject({
    order: "By State, in its own order",
  });
});
