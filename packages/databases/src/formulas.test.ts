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
  optionGiven,
  rowsOf,
  setupChanges,
  setupChangesInWords,
  shownType,
  skippedBecause,
  sortWays,
  testsFor,
  typeToGiveBack,
  valuesOfNew,
  valueInWords,
  workedOut,
  type NamedDatabase,
  type ToWorkOut,
  type WorkedOut,
} from "./index.ts";
import { momentAt, untouched } from "./testing/untouched.ts";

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
const plans = {
  id: "drawings",
  name: "Drawings",
  properties: [
    property("pages", "number"),
    property("stage", "choice", { values: ["Draft", "Built"] }),
    property("boat", "pages", { linksTo: home }),
    property("double", "formula", { formula: "{property:pages}*2" }),
  ],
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
    plans,
  ]).read(line, { database: home });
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
const drawings: Record<string, RowValues> = {
  hull: { pages: 3, stage: "Built", boat: ["raft"] },
  sail: { pages: 5, stage: "Draft", boat: ["raft", "canoe"] },
};
const pages = [
  { id: "mould", title: "New boat", parentId: home, template: "mould", ...untouched },
  ...Object.keys(rows).map((id) => ({ id, title: `The ${id}`, parentId: home, ...untouched })),
  { id: "hull", title: "Hull plan", parentId: "drawings", ...untouched },
  { id: "sail", title: "Sail plan", parentId: "drawings", ...untouched },
  { id: "elsewhere", title: "No drawing", parentId: null, ...untouched },
];

function look(
  properties: Property[],
  more: Partial<ToWorkOut<WorkedOut["setup"]>> = {},
): WorkedOut {
  return workedOut({
    id: home,
    name: "Boats",
    setup: { properties, views: [] },
    others: [plans],
    valuesOf: (id, databaseId) => (databaseId === home ? { ...rows, mould } : drawings)[id] ?? {},
    pages: () => pages,
    momentAt,
    today,
    ...more,
  });
}
/** What a line gives for each row: raft, punt, canoe. */
const gives = (line: string) => {
  const { valuesOf, failureOf } = look([...plain, formula("it", line)]);
  return Object.keys(rows).map((id) => failureOf(id, "it")?.error ?? valuesOf(id)["it"] ?? null);
};

describe("a text that is the name of a value", () => {
  const paint = property("paint", "choice", { values: ["Red", "Oak"] });
  const plan = property("plan", "pages", { linksTo: "drawings", single: true });
  const all = [...plain, paint, plan];
  /** The Property and the name of the value it is, for a row that holds these. */
  const named = (line: string, held: RowValues) => {
    const it = property("it", "formula", { formula: kept(line, all) });
    const { setup, valuesOf } = look([...all, it], {
      valuesOf: (id, databaseId) => (databaseId === home ? held : (drawings[id] ?? {})),
    });
    const found = optionGiven(setup.properties.at(-1)!, valuesOf("raft")["it"] ?? null);
    const owner = [...all, ...plans.properties].find(({ options }) => options?.includes(found!));
    return found && `${owner?.name}: ${found.name}`;
  };

  test.each<[string, RowValues, string | undefined]>([
    ["[Wood]", { wood: "Ash" }, "Wood: Ash"],
    // Written in the line, where the Choice is only read.
    ['IF([Wood]="","Oak",[Wood])', {}, "Wood: Oak"],
    ['IF([Wood]="","None",[Wood])', {}, undefined],
    ['[Wood]&"!"', { wood: "Ash" }, undefined],
    // Of a Choice in another Database, through a link.
    ["[Plan].[Stage]", { plan: ["hull"] }, "Stage: Built"],
    // Two have an Oak: it is that of the one whose values it gives.
    ['IF([Wood]="Oak",[Paint],"")', { wood: "Oak", paint: "Oak" }, "Paint: Oak"],
    ["[Price]", { price: 4 }, undefined],
    ["[Wood]", {}, undefined],
  ])("%s with %j is %s", (line, held, is) => {
    expect(named(line, held)).toBe(is);
  });

  test("through another Formula, and not one that was deleted", () => {
    const first = property("first", "formula", { formula: kept("[Wood]", all) });
    const second = property("second", "formula", { formula: "{property:first}" });
    const given = look([...all, first, second]).setup.properties.at(-1)!;
    expect(optionGiven(given, "Oak")?.name).toBe("Oak");
    const gone = all.map((each) =>
      each.id === "wood"
        ? { ...each, options: each.options!.map((option) => ({ ...option, deleted: true })) }
        : each,
    );
    expect(optionGiven(look([...gone, first]).setup.properties.at(-1)!, "Oak")).toBeUndefined();
  });
});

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

  test.each<[string, unknown[]]>([
    // Into another Database, and back from there.
    ['TEXTJOIN(", ",TRUE,[Plans].[Title])', [null, "Hull plan", null]],
    ["SUM([Plans].[Pages])", [0, 3, 0]],
    ["COUNTA([Drawings])", [2, 0, 1]],
    ["SUM([Drawings].[Double])", [16, 0, 10]],
    ['COUNTIF([Drawings].[Stage],"Built")/COUNTA([Drawings])', [0.5, "#DIV/0!", 0]],
    ['SUMIF([Drawings].[Stage],"Draft",[Drawings].[Pages])', [5, 0, 5]],
    ['FILTER([Drawings],[Drawings].[Stage]="Built")', [["hull"], null, null]],
    ["SUM([Waits].[Plans].[Pages])", [3, 0, 3]],
    // Every row, whether it links here or not. A Template is none.
    ["COUNTA(ALL([Boats]))", [3, 3, 3]],
    ["SUM(ALL([Boats]).[Price])", [13, 13, 13]],
    ["SUM(ALL([Drawings]).[Double])", [16, 16, 16]],
    ["[Price]/SUM(ALL([Boats]).[Price])", [0.307692307692308, 0.692307692307692, null]],
    ["COUNTA(FILTER(ALL([Drawings]),ALL([Drawings]).[Pages]>[Price]))", [1, 0, 0]],
    ["COUNTA([Plans].[Boat].[Drawings])", [0, 2, 0]],
  ])("through links: %s", (line, given) => {
    expect(gives(line)).toEqual(given);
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

  test.each<[string, Partial<Property> | null, object]>([
    ["deleted", { deleted: true }, { error: "#REF!", why: "Price was deleted." }],
    ["of another type", { type: "pages" }, { error: "#VALUE!" }],
    [
      "deleted for good",
      null,
      { error: "#REF!", why: "A Property it reads was deleted for good." },
    ],
  ])("One whose Property is %s says so in each row", (_, now, failure) => {
    const total = formula("total", "[Price]*[Amount]");
    const after = plain.flatMap((each) =>
      each.id !== "price" ? each : now ? { ...each, ...now } : [],
    );
    const { setup, valuesOf, failureOf } = look([...after, total]);
    expect(failureOf("raft", "total")).toMatchObject(failure);
    expect(valuesOf("raft")["total"]).toBeUndefined();
    expect(shownType(setup.properties.at(-1)!)).toBe("formula");
  });
});

describe("What is in a Template", () => {
  // The same two Databases once more, in a Template, whose Boats link to the ones outside.
  const outside = { id: "yards", name: "Yards", properties: [property("beds", "number")] };
  const inside = {
    id: "inside",
    name: "Boats",
    template: "kit",
    properties: [property("yard", "pages", { linksTo: "yards" }), property("cost", "number")],
  };
  const beside = {
    id: "beside",
    name: "Crews",
    template: "kit",
    properties: [property("sails", "pages", { linksTo: "inside" })],
  };
  const held: Record<string, RowValues> = {
    dock: { beds: 4 },
    kayak: { yard: ["dock"], cost: 5 },
    crew: { sails: ["kayak"] },
  };
  const all = [outside, inside, beside];
  const line = (at: (typeof all)[number], words: string) =>
    formulasAmong(all).read(words, { database: at.id });
  const works = (at: (typeof all)[number], row: string, stored: string) => {
    const it = property("it", "formula", { formula: stored });
    const setup = { properties: [...at.properties, it] };
    return workedOut({
      ...at,
      setup,
      others: all.filter((each) => each !== at),
      valuesOf: (id) => held[id] ?? {},
      pages: () => [
        { id: "dock", title: "Dock", parentId: "yards", ...untouched },
        { id: "kayak", title: "Kayak", parentId: "inside", template: "kit", ...untouched },
        { id: "crew", title: "Crew", parentId: "beside", template: "kit", ...untouched },
      ],
      momentAt,
      today,
    }).valuesOf(row)["it"];
  };

  test("is no name for what is outside, nor counted there", () => {
    expect(line(outside, "COUNTA([Boats])").problem?.message).toMatch(/no Property called Boats/);
    // By a line from before it was moved into one.
    expect(works(outside, "dock", "COUNTA({linked:yard})")).toBe(0);
  });

  test("reckons with what is outside, and in the same Template", () => {
    const beds = line(inside, "SUM([Yard].[Beds])+COUNTA([Crews])").formula!.stored;
    expect(works(inside, "kayak", beds)).toBe(5);
    expect(works(beside, "crew", line(beside, "SUM([Sails].[Cost])").formula!.stored)).toBe(5);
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

describe("What a Session doesn't see, of another Database", () => {
  const all = [
    formula("out", "SUM([Plans].[Pages])"),
    formula("title", 'TEXTJOIN(",",TRUE,[Plans].[Title])'),
    formula("into", "COUNTA([Drawings])"),
    formula("built", 'COUNTIF([Drawings].[Stage],"Built")'),
    formula("every", "IFERROR(COUNTA(ALL([Drawings])),0)"),
  ];
  const chain = property("chain", "formula", {
    formula: kept("IFERROR([Into],0)+1", [...plain, ...all]),
  });
  const own = formula("own", 'IF([Wood]="Oak",1,2)');
  const more = property("more", "formula", { formula: "{property:into}*{property:gone}" });
  const properties = [...plain, ...all, chain, own, more];
  const why = (sees: (id: string) => boolean) =>
    look(properties, { sees }).failureOf("raft", "more");
  const errors = (row: string, unseen: string[]) => {
    const { failureOf } = look(properties, { sees: (id) => !unseen.includes(id) });
    return [...all, chain, own].flatMap(({ id }) => (failureOf(row, id)?.hidden ? id : []));
  };

  test("No Page of it is read, counted or named", () => {
    expect(errors("raft", [])).toEqual([]);
    expect(errors("raft", ["sail"])).toEqual(["into", "built", "every", "chain"]);
    expect(errors("punt", ["hull"])).toEqual(["out", "title", "every"]);
    // That nothing there links here is told by the Database.
    expect(errors("punt", ["drawings"])).toEqual(["into", "built", "every", "chain"]);
  });

  test("What is wrong with a line is told only without its names", () => {
    expect(why(() => true)).toMatchObject({ why: "A Property it reads was deleted for good." });
    expect(why((id) => id !== "drawings")).toMatchObject({ hidden: true });
  });
});

test("While the rows of a Database aren't there, nothing says what they would give", () => {
  const properties = [
    ...plain,
    formula("own", "[Price]*2"),
    formula("title", 'TEXTJOIN(",",TRUE,[Plans].[Title])'),
    formula("into", "COUNTA([Drawings])"),
    formula("sum", "IFERROR(SUM([Drawings].[Pages]),0)"),
    formula("every", "COUNTA(ALL([Drawings]))"),
  ];
  const { waits, valuesOf, failureOf, give, formulas } = look(properties, {
    isThere: (id) => id !== "drawings",
    valuesOf: (id) => rows[id] ?? {},
  });
  expect(properties.map(({ id }) => id).filter(waits)).toEqual(["into", "sum", "every"]);
  expect(valuesOf("raft")).toMatchObject({ own: 8, into: undefined, sum: undefined });
  expect(failureOf("raft", "sum")).toMatchObject({ waits: true });
  const { formula: tried } = formulas.read("SUM([Drawings].[Pages])", { database: home });
  expect(give(tried!, "raft")).toMatchObject({ waits: true });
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
      Object.keys(rows).map((id) => ({ id, title: id, ...untouched })),
      { setup, view: { match: "all", filters: [], sorts: [], ...view }, valuesOf, today },
    )
      .map(({ id }) => id)
      .join(" ");

  test.each([
    ["total", "number", "Smallest first"],
    ["late", "checkbox", "Checked first"],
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
    const lines = new Map(
      formulasPutRight(home, [was!], [after!]).map((each) => [each.propertyId, each.formula]),
    );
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
    const ids = formulasPutRight(home, [was], [now]).map(({ propertyId }) => propertyId);
    expect(ids).toEqual(["is", "it"]);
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
    const [right] = formulasPutRight(home, [before!], [after!]);
    expect(right?.formula).toBe(kept('[Wood]="Oak"'));
  });

  test("Those of another Database that read it follow, after the ones they read", () => {
    const boats = {
      id: home,
      name: "Boats",
      properties: [...plain, formula("is", '[Wood]="Oak"')],
    };
    const line = 'IF([Boat].[Is],1,COUNTIF([Boat].[Wood],"Ash"))';
    const read = (database: NamedDatabase) =>
      formulasAmong([boats, database]).read(line, { database: "drawings" }).formula!.stored;
    const single = plans.properties.map((each) =>
      each.id === "boat" ? { ...each, single: true } : each,
    );
    const drawn = { ...plans, properties: single };
    const reads = property("reads", "formula", { formula: read(drawn) });
    const other = { ...drawn, properties: [...single, reads] };
    const text = { ...plain[4]!, type: "text" as const, options: gone };
    const now = {
      ...boats,
      properties: boats.properties.map((each) => (each.id === "wood" ? text : each)),
    };
    const right = formulasPutRight(home, [other, boats], [other, now]);
    expect(right.map(({ databaseId, propertyId }) => `${databaseId} ${propertyId}`)).toEqual([
      "boats is",
      "drawings reads",
    ]);
    expect(right[1]!.formula).toContain('"Ash"');
  });
});

test("Its line is in the Database's history, by the names of then", () => {
  const was = { properties: [...plain, formula("total", "[Price]*2")], views: [] };
  const renamed = was.properties.map((each) =>
    each.id === "price" ? { ...each, name: "Cost" } : each,
  );
  expect(setupChanges(was, { ...was, properties: renamed })).toHaveLength(1);
  const formulas = formulasAmong([{ id: home, name: "Boats", properties: renamed }]);
  expect(heldInWords(renamed.at(-1)!, String, formulas, renamed)).toBe("[Cost]*2");
  const now = {
    ...was,
    properties: was.properties.map((each) =>
      each.id === "total" ? { ...each, formula: kept("[Price]*3") } : each,
    ),
  };
  expect(setupChangesInWords(was, now, String)).toEqual(["Changed the Formula of Total"]);
});

/** A line of one of several Databases, as it is kept. */
const stored = (line: string, all: NamedDatabase[], database: string) =>
  formulasAmong(all).read(line, { database }).formula!.stored;

describe("what a Formula needs back after another type", () => {
  const number = { type: "number" } as const;
  const wood = plain[4]!;
  /** With what the Properties are now, and were before, the newest first: what has to be that again. */
  const needs = (
    line: string,
    now: Record<string, Partial<Property>>,
    before: [property: string, kind: Pick<Property, "type" | "options">][],
    more: Property[] = [],
    of = "it",
  ) => {
    const all = [...plain, formula("it", line), ...more];
    const properties = all.map((each) => ({ ...each, ...now[each.id] }));
    const known = before.map(([id, kind]) => ({ property: id, kind }));
    const found = typeToGiveBack([{ id: home, name: "Boats", properties }], of, known);
    return found && [found.property, found.kind.type];
  };
  const text = { type: "text" } as const;

  test.each<[string, ReturnType<typeof needs>, Parameters<typeof needs>]>([
    ["the type it had", ["price", "number"], ["[Price]*2", { price: text }, [["price", number]]]],
    [
      "the newest one it works with",
      ["price", "number"],
      [
        "[Price]*2",
        { price: { type: "date" } },
        [
          ["price", text],
          ["price", number],
          ["price", { type: "checkbox" }],
        ],
      ],
    ],
    [
      "a Choice with its values",
      ["wood", "choice"],
      [
        '[Wood]="Oak"',
        { wood: { type: "number", options: [] } },
        [["wood", { type: "choice", options: wood.options! }]],
      ],
    ],
    [
      "the first of several",
      ["price", "number"],
      [
        "[Price]*[Amount]",
        { price: text, amount: text },
        [
          ["amount", number],
          ["price", number],
        ],
      ],
    ],
    [
      "one beside another in the Trash",
      ["price", "number"],
      ["SUM([Price])*[Amount]", { price: text, amount: { deleted: true } }, [["price", number]]],
    ],
    ["nothing it knows of", undefined, ["[Price]*2", { price: text }, []]],
    ["nothing while it works", undefined, ["[Price]*2", {}, [["price", text]]]],
    [
      "what is in the Trash first",
      undefined,
      ["[Price]*2", { price: { deleted: true } }, [["price", text]]],
    ],
  ])("%s", (_, found, asked) => {
    expect(needs(...asked)).toEqual(found);
  });

  test("What it reads through a link needs it as well, as far down as that is", () => {
    const boat = plans.properties.map((each) =>
      each.id === "boat" ? { ...each, single: true } : each,
    );
    const drawn = { ...plans, properties: boat };
    const boats = { id: home, name: "Boats", properties: plain };
    const twice = property("twice", "formula", {
      formula: stored("[Boat].[Price]*2", [boats, drawn], drawn.id),
    });
    const withTwice = { ...drawn, properties: [...boat, twice] };
    const sum = property("sum", "formula", {
      formula: stored("SUM([Drawings].[Twice])", [boats, withTwice], home),
    });
    /** What `of` needs, with these Properties as something else than they are. */
    const need = (of: string, other: Record<string, Partial<Property>>) => {
      const now = (database: NamedDatabase): NamedDatabase => ({
        ...database,
        properties: database.properties.map((each) => ({ ...each, ...other[each.id] })),
      });
      const all = [now({ ...boats, properties: [...plain, sum] }), now(withTwice)];
      const before = Object.keys(other).map((id) => {
        const was = [...plain, ...boat].find((each) => each.id === id)!;
        return { property: id, kind: was };
      });
      return typeToGiveBack(all, of, before)?.property;
    };
    expect(need("twice", { price: text })).toBe("price");
    expect(need("sum", { price: text })).toBe("price");
    expect(need("sum", {})).toBeUndefined();
  });

  test("One that reads the Formula at fault needs the same", () => {
    const more = property("more", "formula", { formula: "{property:it}+1" });
    expect(needs("[Price]*2", { price: text }, [["price", number]], [more], "more")).toEqual([
      "price",
      "number",
    ]);
  });
});

test("Which rows fit, and in which order, goes by the day it is", () => {
  const overdue = formula("overdue", "[Due]<TODAY()");
  const left = formula("left", "IF([Due]<TODAY(),100,[Due]-TODAY())");
  const properties = [...plain, overdue, left];
  const view: View = {
    id: "v",
    position: 0,
    name: "Table",
    layout: "table",
    by: null,
    folded: [],
    shown: [],
    widths: {},
    wrapped: [],
    on: null,
    groups: null,
    under: null,
    totals: [],
    chart: { kind: "bars", running: false },
    gallery: { size: "medium", preview: true },
    calendar: { step: "month" },
    timeline: { until: null, step: "month" },
    tiles: [],
    block: null,
    colours: [],
    opens: null,
    match: "all",
    filters: [{ property: "overdue", test: "unticked" }],
    sorts: [{ property: "left", down: true }],
  };
  const due: Record<string, RowValues> = {
    raft: { due: "2026-12-28" },
    punt: { due: "2026-12-30" },
  };
  const on = (day: string, asked: View) => {
    const { setup, valuesOf } = workedOut({
      id: home,
      name: "Boats",
      setup: { properties, views: [] },
      others: [],
      valuesOf: (id) => due[id] ?? {},
      pages: () => pages,
      momentAt,
      today: day,
    });
    const all = [
      { id: "raft", title: "Raft", ...untouched },
      { id: "punt", title: "Punt", ...untouched },
    ];
    return rowsOf(all, { setup, view: asked, valuesOf, today: day }).map(({ id }) => id);
  };
  expect(on("2026-12-28", view)).toEqual(["punt", "raft"]);
  expect(on("2026-12-29", view)).toEqual(["punt"]);
  expect(on("2026-12-29", { ...view, filters: [] })).toEqual(["raft", "punt"]);
});

test("a Property for one Page that holds two: they are counted and shown, and nothing is read through them", () => {
  const properties = [...plain, property("for", "pages", { linksTo: "drawings", single: true })];
  const line = (id: string, words: string) =>
    property(id, "formula", { formula: kept(words, properties) });
  const { valuesOf, failureOf } = workedOut({
    id: home,
    name: "Boats",
    setup: {
      properties: [
        ...properties,
        line("read", "[For].[Pages]"),
        line("count", "COUNTA([For])"),
        line("shown", "[For]"),
      ],
    },
    others: [plans],
    valuesOf: (row): RowValues => (row === "punt" ? { for: ["hull", "deck"] } : { pages: 4 }),
    pages: () => [
      { id: "punt", title: "Punt", parentId: home, ...untouched },
      { id: "hull", title: "Hull", parentId: "drawings", ...untouched },
      { id: "deck", title: "Deck", parentId: "drawings", ...untouched },
    ],
    momentAt,
    today,
  });
  expect(valuesOf("punt")).toMatchObject({ count: 2, shown: ["hull", "deck"] });
  expect(failureOf("punt", "read")).toEqual({
    error: "#VALUE!",
    why: "For holds 2 Pages, though it is set to one.",
  });
});
