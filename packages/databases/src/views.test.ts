// What a View shows of its rows, as tables of input and answer. Today is Monday,
// 28 December 2026, as in the prototype.

import {
  titleColumn,
  type Property,
  type RowValues,
  type StatusPart,
  type StoredValue,
  type View,
  type ViewCondition,
  type ViewSort,
} from "@loom/contract";
import { describe, expect, test } from "vitest";
import {
  conditionInWords,
  freeViewName,
  newView,
  newCondition,
  rowsOf,
  skippedBecause,
  testsOf,
  valuesOfNew,
  valuesOverTemplate,
  viewNamed,
  viewNameTrouble,
  viewPlaced,
  viewsOf,
  viewTrouble,
  withStaying,
} from "./index.ts";
import { untouched } from "./testing/untouched.ts";

const today = "2026-12-28";

const property = (
  id: string,
  type: Property["type"],
  options?: (string | [string, StatusPart])[],
  more: Partial<Property> = {},
): Property => ({
  id,
  position: 0,
  name: id[0]!.toUpperCase() + id.slice(1),
  type,
  deleted: false,
  ...(options && {
    options: options.map((each, position) => {
      const [name, part] = typeof each === "string" ? [each] : each;
      return { id: name, position, name, ...(part ? { part } : {}), deleted: false };
    }),
  }),
  ...more,
});
const setup = {
  properties: [
    property("status", "status", [
      ["Waiting", "todo"],
      ["Doing", "doing"],
      ["Done", "done"],
      ["Cancelled", "done"],
    ]),
    // Not in the order of the alphabet.
    property("size", "choice", ["Small", "Middling", "Large"]),
    property("needs", "tags", ["Rope", "Ladder", "Gloves"]),
    property("due", "date"),
    property("hours", "number"),
    property("who", "text"),
    property("ticked", "checkbox"),
    property("shop", "web"),
    property("plans", "pages"),
    property("gone", "choice", ["A", "B"], { deleted: true }),
  ],
};

const show = (
  rows: Record<string, RowValues>,
  view: Partial<Pick<View, "match" | "filters" | "sorts">>,
  on = setup,
) =>
  rowsOf(
    Object.keys(rows).map((id) => ({ id, title: id, ...untouched })),
    {
      setup: on,
      view: { match: "all", filters: [], sorts: [], ...view },
      valuesOf: (id) => rows[id]!,
      today,
    },
  ).map(({ id }) => id);

describe("one condition", () => {
  test.each<[string, Omit<ViewCondition, "property">, (StoredValue | null)[], string]>([
    ["status", { test: "is", value: "Done" }, ["Waiting", "Done", "Cancelled"], "Done"],
    ["status", { test: "is", value: "done" }, ["Waiting", "Done", "Cancelled"], "Done Cancelled"],
    ["status", { test: "not", value: "done" }, ["Waiting", "Doing", "Cancelled"], "Waiting Doing"],
    // An empty value is not this one either.
    ["size", { test: "not", value: "Small" }, ["Small", "Large", null], "Large null"],
    ["size", { test: "is", value: "Small" }, ["Small", "Large", null], "Small"],
    ["size", { test: "empty" }, ["Small", null], "null"],
    ["size", { test: "filled" }, ["Small", null], "Small"],
    ["needs", { test: "is", value: "Rope" }, [["Gloves", "Rope"], ["Gloves"], null], "Gloves,Rope"],
    [
      "needs",
      { test: "not", value: "Rope" },
      [["Gloves", "Rope"], ["Gloves"], null],
      "Gloves null",
    ],
    ["hours", { test: "less-than", value: 2 }, [1.5, 2, null, -3], "1.5 -3"],
    ["hours", { test: "more-than", value: 2 }, [1.5, 2, null, 3], "3"],
    // An empty value is no 0.
    ["hours", { test: "exactly", value: 0 }, [0, null, 1], "0"],
    ["due", { test: "today" }, ["2026-12-27", today, "2026-12-29", null], today],
    // No day is never before today.
    ["due", { test: "before-today" }, ["2026-12-27", today, null], "2026-12-27"],
    [
      "due",
      { test: "next-7-days" },
      ["2026-12-27", today, "2027-01-04", "2027-01-05", null],
      `${today} 2027-01-04`,
    ],
    [
      "due",
      { test: "last-30-days" },
      ["2026-11-27", "2026-11-28", today, "2026-12-29", null],
      `2026-11-28 ${today}`,
    ],
    ["due", { test: "tomorrow" }, [today, "2026-12-29", "2026-12-30", null], "2026-12-29"],
    // Today is a Monday, the last days of a month and a year.
    [
      "due",
      { test: "this-week" },
      ["2026-12-27", today, "2027-01-03", "2027-01-04", null],
      `${today} 2027-01-03`,
    ],
    [
      "due",
      { test: "next-week" },
      ["2027-01-03", "2027-01-04", "2027-01-10", "2027-01-11"],
      "2027-01-04 2027-01-10",
    ],
    [
      "due",
      { test: "last-month" },
      ["2026-10-31", "2026-11-01", "2026-11-30", "2026-12-01"],
      "2026-11-01 2026-11-30",
    ],
    [
      "due",
      { test: "this-month" },
      ["2026-11-30", "2026-12-01", "2026-12-31", "2027-01-01", null],
      "2026-12-01 2026-12-31",
    ],
    [
      "due",
      { test: "next-month" },
      ["2026-12-31", "2027-01-01", "2027-01-31", "2027-02-01"],
      "2027-01-01 2027-01-31",
    ],
    [
      "due",
      { test: "this-year" },
      ["2025-12-31", "2026-01-01", "2026-12-31", "2027-01-01"],
      "2026-01-01 2026-12-31",
    ],
    ["due", { test: "on", value: "2027-01-05" }, ["2027-01-04", "2027-01-05", null], "2027-01-05"],
    // One with an end is on each of its days, before what comes after its last one, and after what comes before its first.
    [
      "due",
      { test: "on", value: "2027-01-05" },
      ["2027-01-04/2027-01-06", "2027-01-05T14:30 -30m", "2027-01-06/2027-01-07"],
      "2027-01-04/2027-01-06 2027-01-05T14:30 -30m",
    ],
    [
      "due",
      { test: "this-week" },
      ["2026-12-20/2026-12-28", "2027-01-03/2027-01-09", "2027-01-04/2027-01-05"],
      "2026-12-20/2026-12-28 2027-01-03/2027-01-09",
    ],
    [
      "due",
      { test: "before", value: "2027-01-05" },
      ["2027-01-03/2027-01-04", "2027-01-04/2027-01-05"],
      "2027-01-03/2027-01-04",
    ],
    [
      "due",
      { test: "after", value: "2027-01-05" },
      ["2027-01-05/2027-01-06", "2027-01-06T09:00"],
      "2027-01-06T09:00",
    ],
    [
      "due",
      { test: "before", value: "2027-01-05" },
      ["2027-01-04", "2027-01-05", null],
      "2027-01-04",
    ],
    [
      "due",
      { test: "after", value: "2027-01-05" },
      ["2027-01-05", "2027-01-06", null],
      "2027-01-06",
    ],
    // Nothing is not 0, and 0 is not nothing.
    ["hours", { test: "empty" }, [0, 5, null], "null"],
    // As Search finds words: without regard to case or accents.
    ["who", { test: "contains", value: "zoe" }, ["Zoë", "Kim, ZOE", "Kim", null], "Zoë Kim, ZOE"],
    ["who", { test: "contains", value: " a  b " }, ["a b", "ab", null], "a b"],
    ["who", { test: "lacks", value: "kim" }, ["Zoë", "Kim", null], "Zoë null"],
    // Words nobody typed yet count for nothing.
    ["who", { test: "contains", value: " " }, ["Zoë", null], "Zoë null"],
    ["who", { test: "lacks", value: "" }, ["Zoë", null], "Zoë null"],
    [
      "shop",
      { test: "contains", value: "loom" },
      ["https://loom.dev", "https://a.b"],
      "https://loom.dev",
    ],
    // A copied address, whatever of it is shown.
    [
      "shop",
      { test: "contains", value: "https://www.a.b/c/" },
      ["https://www.a.b/c", "https://www.a.b", "https://loom.dev"],
      "https://www.a.b/c",
    ],
    ["shop", { test: "lacks", value: "www.a" }, ["https://www.a.b", "https://a.b"], "https://a.b"],
    [
      "shop",
      { test: "contains", value: "http://" },
      ["https://a.b", "http://loom.dev"],
      "http://loom.dev",
    ],
    ["ticked", { test: "ticked" }, [true, null], "true"],
    ["ticked", { test: "unticked" }, [true, null], "null"],
    ["plans", { test: "filled" }, [["a page"], null], "a page"],
  ])("%s %j", (id, condition, values, fitting) => {
    const rows = Object.fromEntries(
      values.map((value) => [String(value), value === null ? {} : { [id]: value }]),
    );
    expect(show(rows, { filters: [{ property: id, ...condition }] }).join(" ")).toBe(fitting);
  });
});

describe("several conditions", () => {
  const rows = {
    both: { status: "Doing", size: "Small" },
    started: { status: "Doing", size: "Large" },
    small: { status: "Waiting", size: "Small" },
    none: { status: "Waiting" },
  };
  const filters: ViewCondition[] = [
    { property: "status", test: "is", value: "doing" },
    { property: "size", test: "is", value: "Small" },
  ];
  const deleted: ViewCondition = { property: "gone", test: "is", value: "A" };

  test("all of them, or any", () => {
    expect(show(rows, { filters })).toEqual(["both"]);
    expect(show(rows, { filters, match: "any" })).toEqual(["both", "started", "small"]);
  });
  test("one of a deleted Property counts for nothing, either way", () => {
    expect(show(rows, { filters: [filters[0]!, deleted] })).toEqual(["both", "started"]);
    expect(show(rows, { filters: [filters[0]!, deleted], match: "any" })).toEqual([
      "both",
      "started",
    ]);
    expect(show(rows, { filters: [deleted], match: "any" })).toHaveLength(4);
  });
});

test("a condition or a sorting that counts for nothing is named, and says why", () => {
  const size = setup.properties[1]!;
  const withoutLarge = {
    properties: [
      {
        ...size,
        options: size.options!.map((each) => ({ ...each, deleted: each.id === "Large" })),
      },
    ],
  };
  const why = (asked: ViewCondition | ViewSort, on = setup) => skippedBecause(on, asked);
  expect(why({ property: "size", test: "is", value: "Large" })).toBeNull();
  expect(why({ property: "gone", down: false })).toEqual({
    name: "Gone",
    why: "was deleted, so this is skipped",
  });
  expect(why({ property: "size", test: "is", value: "Large" }, withoutLarge)).toEqual({
    name: "Size",
    why: "asks for “Large”, which was deleted, so it is skipped",
  });
  // A Property that is of another type by now.
  expect(why({ property: "hours", test: "today" })).toEqual({
    name: "Hours",
    why: "is of another type now, so this is skipped",
  });
});

const by = (id: string, down = false) => ({ property: id, down });

const title = (condition: Omit<ViewCondition, "property">) => ({
  property: titleColumn,
  ...condition,
});
describe("the rows' titles", () => {
  const rows = { "Mend the fence": {}, "Fix the butt": { hours: 2 }, "Sow beans": { hours: 1 } };
  test("are asked what a Text is, beside any other condition", () => {
    const the = title({ test: "contains", value: "THE" });
    expect(show(rows, { filters: [the] })).toEqual(["Mend the fence", "Fix the butt"]);
    expect(show(rows, { filters: [title({ test: "lacks", value: "the" })] })).toEqual([
      "Sow beans",
    ]);
    expect(show(rows, { filters: [the, { property: "hours", test: "filled" }] })).toEqual([
      "Fix the butt",
    ]);
    expect(show(rows, { filters: [title({ test: "empty" })] })).toEqual([]);
  });
  test("sort the rows, alone or where others tie", () => {
    expect(show(rows, { sorts: [by(titleColumn)] })).toEqual([
      "Fix the butt",
      "Mend the fence",
      "Sow beans",
    ]);
    expect(show(rows, { sorts: [by("size"), by(titleColumn, true)] })).toEqual([
      "Sow beans",
      "Mend the fence",
      "Fix the butt",
    ]);
  });
  test("go by the name the person gave them", () => {
    const named = { ...setup, titleName: "Job" };
    expect(conditionInWords(named, title({ test: "contains", value: "the" }))).toBe(
      "Job contains “the”",
    );
  });
  test("give a new row nothing", () => {
    const view = { match: "all" as const, filters: [title({ test: "contains", value: "the" })] };
    expect(valuesOfNew(setup, view, today)).toEqual({});
  });
});

describe("sorted", () => {
  test.each<[string, boolean, (StoredValue | null)[], string]>([
    ["size", false, ["Large", null, "Small", "Middling"], "Small Middling Large null"],
    // Empty ones come last, whichever way it sorts.
    ["size", true, ["Small", null, "Large"], "Large Small null"],
    ["due", true, [null, "2026-12-01", "2027-01-05"], "2027-01-05 2026-12-01 null"],
    ["hours", false, [10, 9, null, 0], "0 9 10 null"],
    [
      "who",
      false,
      ["kim", null, "Ärne", "Zoe", "Robin 10", "Robin 9"],
      "Ärne kim Robin 9 Robin 10 Zoe null",
    ],
    ["needs", false, [["Gloves"], null, ["Gloves", "Rope"]], "Gloves,Rope Gloves null"],
    [
      "shop",
      false,
      ["https://www.b.example/", "http://a.example/"],
      "http://a.example/ https://www.b.example/",
    ],
    // An unticked one isn't empty.
    ["ticked", false, [null, true], "true null"],
    ["ticked", true, [true, null], "null true"],
  ])("%s, down: %s", (id, down, values, sorted) => {
    const rows = Object.fromEntries(
      values.map((value) => [String(value), value === null ? {} : { [id]: value }]),
    );
    expect(show(rows, { sorts: [by(id, down)] }).join(" ")).toBe(sorted);
  });

  test("by several, and those that tie keep the order by hand", () => {
    const rows = {
      fourth: { size: "Large", due: "2027-01-01" },
      second: { size: "Small", due: "2027-01-02" },
      third: { size: "Small", due: "2027-01-02" },
      first: { size: "Small", due: "2027-01-01" },
    };
    expect(show(rows, { sorts: [by("size"), by("due")] })).toEqual([
      "first",
      "second",
      "third",
      "fourth",
    ]);
    // The other way round, ties still don't turn.
    expect(show(rows, { sorts: [by("size", true)] })).toEqual([
      "fourth",
      "second",
      "third",
      "first",
    ]);
    // A deleted Property sorts nothing.
    expect(show(rows, { sorts: [by("gone"), by("due")] })[0]).toBe("fourth");
  });
});

describe("a new row gets what one exact value is named for", () => {
  test.each<[string, ViewCondition[], RowValues]>([
    ["a value", [{ property: "size", test: "is", value: "Large" }], { size: "Large" }],
    [
      "each of two Tags",
      [
        { property: "needs", test: "is", value: "Rope" },
        { property: "needs", test: "is", value: "Gloves" },
      ],
      { needs: ["Rope", "Gloves"] },
    ],
    ["today", [{ property: "due", test: "today" }], { due: today }],
    ["a tick", [{ property: "ticked", test: "ticked" }], { ticked: true }],
    ["no part of a Status", [{ property: "status", test: "is", value: "done" }], {}],
    ["not what it is not", [{ property: "size", test: "not", value: "Large" }], {}],
    ["no day before today", [{ property: "due", test: "before-today" }], {}],
    ["nothing deleted", [{ property: "gone", test: "is", value: "A" }], {}],
  ])("%s", (_, filters, values) => {
    expect(valuesOfNew(setup, { filters, match: "all" }, today)).toEqual(values);
  });

  test("not where any of several will do", () => {
    const filters: ViewCondition[] = [
      { property: "size", test: "is", value: "Large" },
      { property: "due", test: "today" },
    ];
    expect(valuesOfNew(setup, { filters, match: "any" }, today)).toEqual({});
    // One alone is what it asks for, whatever is set beside it.
    expect(valuesOfNew(setup, { filters: filters.slice(0, 1), match: "any" }, today)).toEqual({
      size: "Large",
    });
  });
});

describe("where a View asks for something else than a Template holds, the View wins", () => {
  const held: RowValues = {
    status: "Done",
    size: "Small",
    needs: ["Rope"],
    due: "2026-12-24",
    plans: ["tour"],
  };
  test.each<[string, ViewCondition[], Record<string, StoredValue | null>]>([
    ["nothing where it asks for nothing", [], {}],
    ["its value", [{ property: "size", test: "is", value: "Large" }], { size: "Large" }],
    [
      "its Tag beside the Template's",
      [{ property: "needs", test: "is", value: "Gloves" }],
      {
        needs: ["Rope", "Gloves"],
      },
    ],
    [
      "this Page beside the Template's",
      [{ property: "plans", test: "this-page" }],
      {
        plans: ["tour", "here"],
      },
    ],
    [
      "empty for what it excludes",
      [{ property: "status", test: "not", value: "done" }],
      {
        status: null,
      },
    ],
    ["empty for what it wants empty", [{ property: "due", test: "empty" }], { due: null }],
    // Emptied it would fit no better.
    ["the Template's where empty won't do either", [{ property: "due", test: "next-7-days" }], {}],
    ["the Template's where that fits", [{ property: "size", test: "filled" }], {}],
  ])("%s", (_, filters, values) => {
    const view = { filters, match: "all" as const };
    const page = { id: "here", parentId: null };
    expect(valuesOverTemplate(setup, view, today, held, page)).toEqual(values);
  });

  test("never what a Formula gives, which is worked out", () => {
    const total = property("total", "formula", undefined, { formula: "1 + 1" });
    const withTotal = { properties: [...setup.properties, total] };
    const filters: ViewCondition[] = [{ property: "total", test: "empty" }];
    const holding = { ...held, total: 2 };
    expect(valuesOverTemplate(withTotal, { filters, match: "all" }, today, holding)).toEqual({});
  });

  test("not where any of several will do", () => {
    const filters: ViewCondition[] = [
      { property: "size", test: "is", value: "Large" },
      { property: "due", test: "empty" },
    ];
    expect(valuesOverTemplate(setup, { filters, match: "any" }, today, held)).toEqual({});
  });
});

describe("the row the person is at stays where it was", () => {
  const among = ["a", "b", "c", "d"];
  test.each<[string, string[], string]>([
    ["when it doesn't fit anymore", ["a", "c", "d"], "abcd"],
    ["when it would move", ["a", "c", "d", "b"], "abcd"],
    ["as what was over it goes", ["c", "d"], "bcd"],
    ["as others come", ["new", "a", "x", "c"], "newabxc"],
  ])("%s", (_, fitting, shown) => {
    const rows = fitting.map((id) => ({ id, title: id, ...untouched }));
    expect(
      withStaying(rows, { id: "b", among }, { id: "b", title: "b", ...untouched })
        .map(({ id }) => id)
        .join(""),
    ).toBe(shown);
  });
  test("but not one that was deleted", () => {
    expect(withStaying([{ id: "a" }], { id: "b", among }, undefined)).toEqual([{ id: "a" }]);
  });
});

const viewAt = (id: string, position: number, name = id) =>
  newView({ name, shown: [] }, position, id);

test("Views have a name of their own, and an order", () => {
  const views = { views: [viewAt("b", 1), viewAt("a", 0, "Table")] };
  expect(viewsOf(views).map(({ id }) => id)).toEqual(["a", "b"]);
  expect(viewNameTrouble("table ", views)).toBe("There is already a View called “Table”.");
  expect(viewNameTrouble("table", views, "a")).toBeNull();
  expect(viewNameTrouble("x".repeat(101), views)).toBe("A name has at most 100 characters.");
  expect(freeViewName("Table", views)).toBe("Table 2");
  expect([...viewPlaced(views, "b", "a")]).toEqual([["b", -1]]);
  expect([...viewPlaced(views, "b", null)]).toEqual([]);
});

test("two Views from before their names counted as the same stay as they are", () => {
  const views = { views: [viewAt("a", 0, "Straße"), viewAt("b", 1, "STRASSE")] };
  expect(["Straße", "STRASSE", "strasse"].map((name) => viewNamed(name, views)?.id)).toEqual([
    "a",
    "b",
    "b",
  ]);
  expect(viewNameTrouble("STRASSE", views, "b")).toBeNull();
  expect(viewNameTrouble("strasse", views, "b")).toBe("There is already a View called “Straße”.");
  expect(viewNameTrouble("Strasse", views)).toBe("There is already a View called “STRASSE”.");
});

test("a Formula that doesn't work is said to be that, and not Pages", () => {
  const broken = { properties: [property("total", "formula")] };
  const none = { filters: [], sorts: [] };
  expect(viewTrouble(broken, none, { sorts: [{ property: "total", down: false }] })).toBe(
    "Rows can't be sorted by Total, which doesn't work now.",
  );
  expect(viewTrouble(broken, none, { filters: [{ property: "total", test: "empty" }] })).toBe(
    "Total doesn't work now, so nothing can be asked of it.",
  );
  expect(viewTrouble(setup, none, { sorts: [{ property: "plans", down: false }] })).toBe(
    "Rows can't be sorted by Plans, which holds Pages.",
  );
});

test("a View isn't set to what can't be, but keeps what became so", () => {
  const none = { filters: [], sorts: [] };
  const trouble = (filters: ViewCondition[], sorts: ViewSort[] = [], was = none) =>
    viewTrouble(setup, was, { filters, sorts });
  expect(trouble([{ property: "gone", test: "is", value: "A" }])).toBeNull();
  expect(trouble([{ property: "due", test: "is", value: "A" }])).toBe(
    "That can't be asked of Due.",
  );
  expect(trouble([{ property: "size", test: "is", value: "Huge" }])).toBe(
    "Size has no such value anymore.",
  );
  expect(trouble([{ property: "size", test: "is", value: "done" }])).toBe(
    "Size has no such value anymore.",
  );
  expect(trouble([{ property: "other", test: "empty" }])).toMatch("no such Property");
  const odd: ViewCondition = { property: "hours", test: "today" };
  expect(viewTrouble(setup, { filters: [odd], sorts: [] }, { filters: [odd] })).toBeNull();
  const sorted = { property: "due", down: false };
  expect(trouble([], [sorted, { ...sorted, down: true }])).toBe(
    "A View sorts by a Property only once.",
  );
  expect(trouble([], [{ property: "plans", down: false }])).toMatch("can't be sorted by Plans");
});

const words = (condition: ViewCondition) => conditionInWords(setup, condition);

test("a condition in words", () => {
  expect(words({ property: "status", test: "not", value: "done" })).toBe(
    "Status is not any under Done",
  );
  expect(words({ property: "needs", test: "is", value: "Rope" })).toBe("Needs is Rope");
  expect(words({ property: "who", test: "contains", value: "Kim" })).toBe("Who contains “Kim”");
  expect(words({ property: titleColumn, test: "empty" })).toBe("Title is empty");
  expect(words({ property: "due", test: "next-7-days" })).toBe("Due is in the next 7 days");
});

describe("this Page", () => {
  const page = { id: "tour", parentId: "tours" };
  const rows = { Book: { plans: ["tour"] }, Pack: { plans: ["other", "tour"] }, Rest: {} };
  const filters: ViewCondition[] = [{ property: "plans", test: "this-page" }];
  const shows = (filter: Partial<Pick<View, "match" | "filters">>, at?: typeof page) =>
    rowsOf(
      Object.keys(rows).map((id) => ({ id, title: id, ...untouched })),
      {
        setup,
        view: { match: "all", sorts: [], filters, ...filter },
        valuesOf: (id) => rows[id as keyof typeof rows] as RowValues,
        today,
        page: at,
      },
    ).map(({ id }) => id);

  test("leaves the rows that link to the Page the View stands in, and none without one", () => {
    expect(shows({}, page)).toEqual(["Book", "Pack"]);
    expect(shows({}, { ...page, id: "elsewhere" })).toEqual([]);
    expect(shows({})).toEqual([]);
  });

  test("gives a new row that link, unless the Property links to other rows alone", () => {
    const view = { match: "all" as const, filters };
    expect(valuesOfNew(setup, view, today, page)).toEqual({ plans: ["tour"] });
    expect(valuesOfNew(setup, view, today)).toEqual({});
    const [tours, people] = ["tours", "people"].map((linksTo) => ({
      properties: [property("plans", "pages", undefined, { linksTo })],
    }));
    expect(valuesOfNew(tours!, view, today, page)).toEqual({ plans: ["tour"] });
    expect(valuesOfNew(people!, view, today, page)).toEqual({});
  });

  test("is asked of links alone, and only in a Page", () => {
    const plans = setup.properties.find(({ id }) => id === "plans")!;
    expect(newCondition(plans)).toEqual({ property: "plans", test: "empty" });
    expect(newCondition(plans, true)).toEqual({ property: "plans", test: "this-page" });
    expect(
      testsOf(
        setup.properties.find(({ type }) => type === "tags")!,
        true,
      ),
    ).not.toContain("this-page");
    expect(skippedBecause(setup, { property: "size", test: "this-page" })?.why).toMatch(/type/);
    expect(viewTrouble(setup, { filters: [], sorts: [] }, { filters })).toBe(
      "Only a View in a Page's text can ask for this Page.",
    );
    expect(conditionInWords(setup, filters[0]!)).toBe("Plans is this Page");
  });
});
