// Formulas over a Database's rows, as tables of a line and what comes of it. The
// language has its own tests (packages/formula); here is what a Database adds: its
// values and Pages, what a View makes of a result, and what another type leaves.

import type { Property, RowValues, View } from "@loom/contract";
import { describe, expect, test } from "vitest";
import {
  conditionTrouble,
  converted,
  fittingValue,
  formulasAmong,
  formulasPutRight,
  heldInWords,
  isSortable,
  kindTrouble,
  rowsOf,
  setupChanges,
  setupChangesInWords,
  shownType,
  skippedBecause,
  sortWays,
  testsFor,
  valuesOfNew,
  valueInWords,
  workedOut,
  type WorkedOut,
} from "./index.ts";

const today = "2026-12-28";
const home = "boats";

const property = (
  id: string,
  type: Property["type"],
  more: Partial<Property> & { values?: string[] } = {},
): Property => {
  const { values, ...rest } = more;
  return {
    id,
    position: 0,
    name: id[0]!.toUpperCase() + id.slice(1),
    type,
    deleted: false,
    ...(values && {
      options: values.map((name, position) => ({ id: name, position, name, deleted: false })),
    }),
    ...rest,
  };
};
const plain = [
  property("price", "number"),
  property("amount", "number"),
  property("due", "date"),
  property("paid", "checkbox"),
  property("wood", "choice", { values: ["Oak", "Ash"] }),
  property("waits", "pages", { linksTo: home }),
  property("plans", "pages", { linksTo: "drawings" }),
  property("about", "pages"),
];

/** What a line is kept as, in a Database with these Properties. */
function kept(line: string, properties: readonly Property[] = plain): string {
  const { formula, problem } = formulasAmong([
    { id: home, name: "Boats", properties: [...properties] },
  ]).read(line, {
    database: home,
  });
  if (!formula) throw new Error(problem.message);
  return formula.stored;
}
const formula = (id: string, line: string, more: Partial<Property> = {}) =>
  property(id, "formula", { formula: kept(line), ...more });

const rows: Record<string, RowValues> = {
  raft: { price: 4, amount: 3, due: "2026-12-20", wood: "Oak", waits: ["punt", "gone"] },
  punt: { price: 9, amount: 0, paid: true, wood: "Ash", plans: ["hull", "elsewhere"] },
  canoe: { amount: 2, waits: ["punt"] },
};
/** A Template holds values as a row does, but no Formula of a row counts it. */
const mould: RowValues = { price: 100, waits: ["punt"] };
const pages = [
  { id: "mould", title: "New boat", parentId: home, template: "mould" },
  ...Object.keys(rows).map((id) => ({ id, title: `The ${id}`, parentId: home })),
  { id: "hull", title: "Hull plan", parentId: "drawings" },
  { id: "elsewhere", title: "No drawing", parentId: null },
];

function look(properties: Property[], more: { sees?: (id: string) => boolean } = {}): WorkedOut {
  return workedOut({
    id: home,
    name: "Boats",
    setup: { properties, views: [] },
    valuesOf: (id) => (id === "mould" ? mould : (rows[id] ?? {})),
    pages: () => pages,
    today,
    ...more,
  });
}
/** What a line gives for each row: raft, punt, canoe. */
const gives = (line: string) => {
  const { valuesOf, failureOf } = look([...plain, formula("it", line)]);
  return Object.keys(rows).map((id) => failureOf(id, "it")?.error ?? valuesOf(id)["it"] ?? null);
};

describe("over a row", () => {
  test.each<[string, unknown[]]>([
    ["[Price]*[Amount]", [12, 0, null]],
    // The 15 digits that Excel shows.
    ["[Price]/[Amount]", [1.33333333333333, "#DIV/0!", null]],
    ["[Due]<TODAY()", [true, false, false]],
    ["[Due]+1", ["2026-12-21", null, null]],
    ['IF([Wood]="Oak","hard","soft")', ["hard", "soft", "soft"]],
    ['[Title]&"!"', ["The raft!", "The punt!", "The canoe!"]],
    // A Page that was deleted, or is outside the limit, is no link any more.
    ["COUNTA([Waits])", [1, 0, 1]],
    ["COUNTA([Plans])", [0, 1, 0]],
    ["[Waits]", [["punt"], null, ["punt"]]],
    // Links between the rows of one Database go both ways.
    ["SUM([Waits].[Price])", [9, 0, 9]],
    ["COUNTA([Boats])", [0, 2, 0]],
  ])("%s", (line, given) => {
    expect(gives(line)).toEqual(given);
  });

  test("Titles of Pages elsewhere can be read through a link, and not their Properties yet", () => {
    expect(gives('TEXTJOIN(", ",TRUE,[Plans].[Title])')).toEqual([null, "Hull plan", null]);
    expect(() => kept("[Plans].[Pages]")).toThrow(
      "Formulas can't read the Properties of another Database yet.",
    );
  });

  test("A Formula reads another one, and what each row holds beside them stays", () => {
    const total = formula("total", "[Price]*[Amount]");
    const more = property("more", "formula", { formula: kept("[Total]+1", [...plain, total]) });
    const { valuesOf } = look([...plain, total, more]);
    expect(valuesOf("raft")).toMatchObject({ ...rows["raft"], total: 12, more: 13 });
  });

  test("An error comes with its sentence", () => {
    const { failureOf } = look([...plain, formula("it", "[Price]/[Amount]")]);
    expect(failureOf("punt", "it")).toEqual({ error: "#DIV/0!", why: "It divides by 0." });
    expect(failureOf("raft", "it")).toBeUndefined();
    expect(failureOf("raft", "price")).toBeUndefined();
  });

  test.each<[string, Partial<Property>, object]>([
    ["deleted", { deleted: true }, { error: "#REF!", why: "Price was deleted." }],
    ["of another type", { type: "pages" }, { error: "#VALUE!" }],
  ])("One whose Property is %s says so in each row", (_, now, failure) => {
    const total = formula("total", "[Price]*[Amount]");
    const after = plain.map((each) => (each.id === "price" ? { ...each, ...now } : each));
    const { setup, valuesOf, failureOf } = look([...after, total]);
    expect(failureOf("raft", "total")).toMatchObject(failure);
    expect(valuesOf("raft")["total"]).toBeUndefined();
    expect(shownType(setup.properties.at(-1)!)).toBe("formula");
  });
});

test("What a Session doesn't see is neither read nor counted, past IFERROR too", () => {
  const properties = [
    ...plain,
    formula("own", "[Price]*2"),
    formula("through", "IFERROR(SUM([Waits].[Price]),0)"),
    formula("into", "IFERROR(COUNTA([Boats]),0)"),
  ];
  const { failureOf, valuesOf } = look(properties, { sees: (id) => id !== "punt" });
  expect(valuesOf("raft")["own"]).toBe(8);
  expect(failureOf("raft", "through")).toMatchObject({ error: "reads another Project" });
  expect(valuesOf("raft")["through"]).toBeUndefined();
  const hidden = look(properties, { sees: (id) => id === "punt" });
  expect(hidden.failureOf("punt", "into")).toMatchObject({ error: "reads another Project" });
});

describe("in a View", () => {
  const properties = [
    ...plain,
    formula("total", "[Price]*[Amount]", { look: "euro" }),
    formula("rate", "[Amount]/[Amount]", { look: "percent" }),
    formula("late", "[Due]<TODAY()"),
    formula("next", "[Due]+1"),
    formula("said", '[Wood]&""'),
    formula("links", "[Waits]"),
    property("broken", "formula", { formula: "{property:gone}*2" }),
  ];
  const { setup, valuesOf } = look(properties);
  const of = (id: string) => setup.properties.find((each) => each.id === id)!;
  const inWords = (id: string, value: number | string | boolean) =>
    valueInWords(of(id), value, { today });
  const show = (view: Partial<View>) =>
    rowsOf(
      Object.keys(rows).map((id) => ({ id })),
      { setup, view: { match: "all", filters: [], sorts: [], ...view }, valuesOf, today },
    )
      .map(({ id }) => id)
      .join(" ");

  test.each([
    ["total", "number", "Smallest first"],
    ["late", "checkbox", "Ticked first"],
    ["next", "date", "Earliest first"],
    ["said", "text", "A to Z"],
  ] as const)("%s is asked and sorted as a %s", (id, type, way) => {
    expect(shownType(of(id))).toBe(type);
    expect(testsFor[shownType(of(id))]).toEqual(testsFor[type]);
    expect(sortWays(of(id))[0]).toBe(way);
    expect(isSortable(of(id))).toBe(true);
  });

  test("One that gives Pages isn't sorted, and one that doesn't work is asked nothing", () => {
    expect(isSortable(of("links"))).toBe(false);
    expect(isSortable(of("broken"))).toBe(false);
    expect(testsFor[shownType(of("broken"))]).toEqual([]);
    expect(conditionTrouble(of("broken"), { test: "empty" })).not.toBeNull();
    const why = { name: "Broken", why: "doesn't work now, so this is skipped" };
    expect(skippedBecause(setup, { property: "broken", test: "empty" })).toEqual(why);
    expect(skippedBecause(setup, { property: "broken", down: true })).toEqual(why);
  });

  test("Empty ones and those with an error come last, whichever way it sorts", () => {
    expect(show({ sorts: [{ property: "total", down: false }] })).toBe("punt raft canoe");
    expect(show({ sorts: [{ property: "total", down: true }] })).toBe("raft punt canoe");
    // 0/0 for the punt.
    expect(show({ sorts: [{ property: "rate", down: true }] })).toBe("raft canoe punt");
  });

  test("Filters ask what it gives, and an error is no value", () => {
    expect(show({ filters: [{ property: "late", test: "ticked" }] })).toBe("raft");
    expect(show({ filters: [{ property: "next", test: "before-today" }] })).toBe("raft");
    expect(show({ filters: [{ property: "rate", test: "filled" }] })).toBe("raft canoe");
    expect(show({ filters: [{ property: "rate", test: "empty" }] })).toBe("punt");
  });

  test("A new row gets nothing for a Formula that is asked for", () => {
    const filters: View["filters"] = [
      { property: "late", test: "ticked" },
      { property: "next", test: "today" },
      { property: "paid", test: "ticked" },
    ];
    expect(valuesOfNew(setup, { match: "all", filters }, today)).toEqual({ paid: true });
  });

  test("It is shown as its kind is, with its look", () => {
    expect(inWords("total", 12)).toBe("€12.00");
    expect(inWords("rate", 0.5)).toBe("50%");
    expect(inWords("next", "2026-12-29")).toBe("Tomorrow");
    expect([true, false].map((late) => inWords("late", late))).toEqual(["Yes", "No"]);
  });
});

test("Nothing is kept for a Formula, and it becomes no other type", () => {
  const total = formula("total", "[Price]*2");
  expect(fittingValue(total, 5)).toBeUndefined();
  expect(converted({ type: "number" }, { type: "formula" }, 5, today)).toBeUndefined();
  expect(kindTrouble(total, "number", [total])).toBe("Only for a new Property");
  expect(kindTrouble(plain[0]!, "formula", plain)).toBe("Only for a new Property");
});

describe("what it says after another type", () => {
  const putRight = (line: string, now: Partial<Property>, more: Property[] = []) => {
    const [was, after] = [
      plain,
      plain.map((each) => (each.id === "wood" ? { ...each, ...now } : each)),
    ].map((all) => ({
      id: home,
      name: "Boats",
      properties: [...all, formula("it", line), ...more],
    }));
    const lines = formulasPutRight(was!, after!);
    const properties = after!.properties.map((each) => ({
      ...each,
      ...(lines.has(each.id) ? { formula: lines.get(each.id)! } : {}),
    }));
    return [
      lines.has("it"),
      formulasAmong([{ ...after!, properties }]).of("it").formula?.line ?? "doesn't work",
    ];
  };
  const gone = plain[4]!.options!.map((each) => ({ ...each, deleted: true }));

  test.each<[string, string, Partial<Property>, [boolean, string]]>([
    // The names of the values become the text they are.
    ["a Text", '[Wood]="Oak"', { type: "text", options: gone }, [true, '[Wood]="Oak"']],
    ["a Status", '[Wood]="Oak"', { type: "status" }, [false, '[Wood]="Oak"']],
    ["a Number", '[Wood]="Oak"', { type: "number", options: gone }, [false, "doesn't work"]],
    ["a Text", '[Price]*2&"Oak"', { type: "text", options: gone }, [false, '[Price]*2&"Oak"']],
  ])("%s: %s", (_, line, now, then) => {
    expect(putRight(line, now)).toEqual(then);
  });

  test("One that reads another that has to be put right first", () => {
    const first = formula("is", '[Wood]="Ash"');
    const line = kept('IF([Is],1,IF([Wood]="Oak",2,3))', [...plain, first]);
    const both = [property("it", "formula", { formula: line }), first];
    const was = { id: home, name: "Boats", properties: [...plain, ...both] };
    const text = { ...plain[4]!, type: "text" as const, options: gone };
    const now = {
      ...was,
      properties: was.properties.map((each) => (each.id === "wood" ? text : each)),
    };
    expect([...formulasPutRight(was, now).keys()].toSorted()).toEqual(["is", "it"]);
  });

  test("A Text that became a Choice is asked for its value from then on", () => {
    const text = { ...plain[4]!, type: "text" as const, options: [] };
    const was = [...plain.filter(({ id }) => id !== "wood"), text];
    const it = property("it", "formula", { formula: kept('[Wood]="Oak"', was) });
    const [before, after] = [
      [...was, it],
      [...plain, it],
    ].map((properties) => ({
      id: home,
      name: "Boats",
      properties,
    }));
    expect(formulasPutRight(before!, after!).get("it")).toBe(kept('[Wood]="Oak"'));
  });
});

test("Its line is in the Database's history, by the names of then", () => {
  const was = { properties: [...plain, formula("total", "[Price]*2")], views: [] };
  const renamed = was.properties.map((each) =>
    each.id === "price" ? { ...each, name: "Cost" } : each,
  );
  expect(setupChanges(was, { ...was, properties: renamed })).toHaveLength(1);
  const formulas = formulasAmong([{ id: home, name: "Boats", properties: renamed }]);
  expect(heldInWords(renamed.at(-1)!, String, formulas)).toBe("[Cost]*2");
  const now = {
    ...was,
    properties: was.properties.map((each) =>
      each.id === "total" ? { ...each, formula: kept("[Price]*3") } : each,
    ),
  };
  expect(setupChangesInWords(was, now, String)).toEqual(["Changed the Formula of Total"]);
});
