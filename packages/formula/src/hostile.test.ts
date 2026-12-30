// Lines that nobody means well with, or nobody thought about. Whatever is in one,
// it is answered soon, with a message or a value, and never thrown out of the package.

import { describe, expect, test } from "vitest";
import { formulasOf, workOut, type DatabaseSetup, type Source, type StoredValue } from "./index.ts";
import { databases, giving, rows, sourceOf } from "./testing/sample.ts";

const formulas = formulasOf(databases);
const place = { database: "tasks" };
const nested = (open: string, middle: string, close: string, depth: number) =>
  open.repeat(depth) + middle + close.repeat(depth);
const said = (line: string) => formulas.read(line, place).problem?.message;

describe("a line as long as one can be", () => {
  const longest = 8192;
  const fill = (part: string, end = "") =>
    part.repeat(Math.floor((longest - end.length) / part.length)) + end;

  test("is no longer than that", () => {
    expect(said(fill("1+", "1"))).toBeUndefined();
    expect(said(`${"1+".repeat(4096)}1`)).toBe(
      "A Formula can have up to 8,192 characters, and this one has 8,193.",
    );
    expect(said("[Price]+".repeat(1_000_000))).toContain("8,000,000");
  });

  test("goes from left to right without getting deeper", () => {
    const given = giving("tasks");
    expect(given(fill("1+", "1"))).toBe(4096);
    expect(given(fill("-", "1"))).toBe(-1);
    expect(given(fill("+", "1"))).toBe(1);
    expect(given(`SUM(${fill("1,", "1)").slice(4)}`)).toBe(4094);
    expect(given(fill("[Price]+", "0"))).toBe(10_230);
  });

  test("can be nested 64 deep, as in Excel, and no deeper", () => {
    const given = giving("tasks");
    expect(given(nested("(", "7", ")", 64))).toBe(7);
    expect(given(nested("ABS(1+", "7", ")", 64))).toBe(71);
    expect(said(nested("(", "7", ")", 65))).toBe(
      "Parentheses can go 64 deep, and these go deeper.",
    );
    expect(said(nested("IF(TRUE,", "7", ")", 900))).toBe(
      "Parentheses can go 64 deep, and these go deeper.",
    );
  });

  test.each([
    "(",
    ")",
    "[",
    "]",
    '"',
    "'",
    "-",
    "%",
    ".",
    ",",
    "=",
    "<>",
    "{",
    "&&",
    "👍",
    "\0",
    "\n",
    "1",
    "1e",
    "1.",
    "a",
    "ß",
    "a.",
    "[a]",
    "[a].",
    "[Waits for].",
    "[Tasks].[Waits for].",
    "['",
    "[']",
    '""',
    '"" ',
    "SUM(",
    "IF(",
    "(1+",
    "1^",
    "1%^",
    "2&",
    "SUM(1,",
    "constructor(",
    "[__proto__].",
    "\u0301",
    "\u200b",
    "\ud800",
  ])("made of %j only", (part) => {
    for (const end of ["", "1", "]", ")", '"', "[Price]"]) {
      const line = fill(part, end);
      const { problem } = formulas.read(line, place);
      expect(problem === undefined || problem.message.length < 9000).toBe(true);
      expect(
        problem === undefined || (problem.from <= problem.to && problem.to <= line.length),
      ).toBe(true);
      formulas.suggest(line, line.length, place);
      formulas.suggest(line, line.length >> 1, place);
    }
  });
});

/** Tasks with these Formulas, each called like its id. */
const chain = (count: number, line: (index: number) => string): DatabaseSetup[] => [
  {
    id: "tasks",
    name: "Tasks",
    properties: [
      { id: "price", name: "Price", type: "number" },
      { id: "waits", name: "Waits for", type: "pages", linksTo: "tasks" },
      ...Array.from({ length: count }, (_, index) => ({
        id: `f${index}`,
        name: `F${index}`,
        type: "formula" as const,
        formula: line(index),
      })),
    ],
  },
];

const before = (index: number) => `{property:f${index - 1}}`;
const next = (index: number) => (index === 0 ? "{property:price}" : `${before(index)}+1`);
const deep = (index: number) => nested("(1+2*3^", index === 0 ? "1" : before(index), ")", 64);
const twice = (index: number) => (index === 0 ? "1" : `${before(index)}+${before(index)}`);

describe("Formulas that read Formulas", () => {
  const source: Source = {
    today: "2026-12-28",
    title: () => null,
    value: () => 1,
    linksTo: () => [],
    rows: () => [],
  };
  function last(count: number, line: (index: number) => string, at = source) {
    const { formula, problem } = formulasOf(chain(count, line)).of(`f${count - 1}`);
    return formula ? workOut(at)(formula, "a").value : problem?.message;
  }

  test("in a long row", () => {
    expect(last(200, next)).toBe(200);
    expect(last(20_000, next)).toMatch(
      /^F\d+ doesn't work: Too many Formulas read one another here/,
    );
  });

  test("in a row, each as deep as one can be", () => {
    expect(last(1, deep)).toBeTypeOf("undefined");
    expect(last(50, deep)).toContain("Too many Formulas read one another");
  });

  test("twice each, which doubles with every one", () => {
    expect(last(100, twice)).toBe(Number((2 ** 99).toPrecision(15)));
  });

  test("in one big circle", () => {
    const { problem } = formulasOf(chain(2000, (index) => `{property:f${(index + 1) % 2000}}`)).of(
      "f0",
    );
    expect(problem?.loop).toHaveLength(2000);
    expect(problem?.message).toBe(
      "F0 would read itself: it reads F1, which reads F2, which reads F3, and so on through 1996 more.",
    );
  });
});

const many = (part: string) => `SUM(${Array.from({ length: 130 }, () => part).join(",")})`;

describe("what grows", () => {
  const everyone = Array.from({ length: 300 }, (_, index) => `p${index}`);
  const crowd = giving("tasks", {
    ...sourceOf(rows),
    title: () => "a".repeat(30_000),
    value: (_, property) => (property === "waits" ? everyone : null),
    linksTo: () => everyone,
    rows: () => everyone,
  });

  test("Pages that all link to one another", () => {
    expect(crowd("COUNTA([Waits for].[Waits for])")).toBe(90_000);
    for (const line of [
      `COUNTA(${Array.from({ length: 500 }, () => "[Waits for]").join(".")})`,
      `COUNTA(${Array.from({ length: 900 }, () => "[Tasks]").join(".")})`,
      `IFERROR(COUNTA([Waits for].[Waits for].[Waits for].[Waits for]),0)`,
    ]) {
      expect(crowd.whole(line)).toEqual({
        error: "#CALC!",
        why: "It reads too many values to be worked out.",
      });
    }
  });

  test("a text", () => {
    const given = giving("tasks");
    const wide = `"${"a".repeat(1000)}"`;
    const doubled = "SUBSTITUTE(".repeat(60) + '"a"' + ',"a","aa")'.repeat(60);
    expect(given.whole(doubled)).toEqual({
      error: "#VALUE!",
      why: "The text gets longer than 32,767 characters.",
    });
    expect(given(`LEN(SUBSTITUTE(SUBSTITUTE(${wide},"a",${wide}),"a",${wide}))`)).toBe("#VALUE!");
    expect(crowd("LEN([Title]&[Title])")).toBe("#VALUE!");
    expect(crowd('LEN(TEXTJOIN(",",TRUE,[Waits for].[Title]))')).toBe("#VALUE!");
    expect(crowd('LEN(TEXTJOIN(",",TRUE,[Title]))')).toBe(30_000);
  });

  test("many long texts at once", () => {
    const parts = Array.from({ length: 200 }, () => 'SUBSTITUTE([Waits for].[Title],"a","b")').join(
      "&",
    );
    expect(crowd(`COUNTA(${parts})`)).toBe("#CALC!");
  });

  test("a text looked for among long ones", () => {
    // 130 times 300 texts: only what is about as long as the text looked for is read.
    const start = performance.now();
    expect(crowd(many('COUNTIF([Waits for].[Title],"b")'))).toBe(0);
    expect(crowd(many('SUMIF([Waits for].[Title],"<>b",[Waits for].[Price])'))).toBe(0);
    expect(performance.now() - start).toBeLessThan(500);
    // What does take long is counted.
    for (const wanted of ["[Title]", '"<="&[Title]', '"a?"', '"<>b*"']) {
      expect(crowd(many(`COUNTIF([Waits for].[Title],${wanted})`))).toBe("#CALC!");
    }
    expect(crowd("COUNTIF([Waits for].[Title],[Title])")).toBe(300);
  });

  test("a pattern that could be tried in a great many ways", () => {
    const pattern = `*${"a".repeat(250)}b`;
    expect(crowd(`COUNTIF([Waits for].[Title],"${pattern}")`)).toBe("#CALC!");
    expect(crowd(`COUNTIF([Title],"${pattern}")`)).toBe(0);
    expect(said(`COUNTIF([Waits for].[Title],"${"*a".repeat(200)}")`)).toBe(
      "With * or ? it can have up to 255 characters.",
    );
  });
});

test.each([
  ["constructor(1)", "Loom has no function called constructor."],
  ["__proto__(1)", "Loom has no function called __proto__."],
  ["toString()", "Loom has no function called toString."],
  ["__proto__", "“__proto__” isn't a function. A Property's name goes in [ ], and text in \" \"."],
  ["[__proto__]", "There is no Property called __proto__."],
  ["[constructor]", "There is no Property called constructor."],
  ["[Spec].[__proto__]", "There is no Property called __proto__."],
  ['[Status]="constructor"', "“constructor” isn't one of its values: Open, Doing, Done."],
])("%s is a name like any other", (line, message) => {
  expect(said(line)).toBe(message);
});

test("what the caller answers is taken for what it is, or for nothing", () => {
  const odd: (StoredValue | undefined)[] = [
    null,
    undefined,
    "",
    "x",
    "2026-02-30",
    "9999999-01-01",
    Number.NaN,
    Infinity,
    -0,
    [],
    ["x"],
    true,
    "__proto__",
  ];
  for (const value of odd) {
    const given = giving("tasks", {
      today: "2026-12-28",
      title: () => "",
      value: () => value,
      linksTo: () => ["a", "a"],
      rows: () => ["a"],
    });
    expect(given("[Price]")).toBe(typeof value === "number" && Number.isFinite(value) ? 0 : null);
    expect(given("[Due date]")).toBeNull();
    expect(given("[Status]")).toBeNull();
    expect(given("COUNTA([Tags])")).toBe(0);
    expect(given("[Paid]")).toBe(value === true);
    expect(given("[Title]")).toBeNull();
    expect(given("[Tasks]")).toEqual(["a"]);
  }
  expect(() => workOut({ ...sourceOf(rows), today: "today" })).toThrow("Today is a day");
});

test("20,000 lines put together at random", () => {
  // The same ones each time: a small generator with a fixed start.
  let seed = 20261228;
  const upTo = (below: number) => {
    seed = (Math.imul(seed, 1_103_515_245) + 12_345) & 0x7f_ff_ff_ff;
    return (seed >> 8) % below;
  };
  const parts = [
    ..."()+-*/^&=<>,.%".split(""),
    "<>",
    "<=",
    ">=",
    " ",
    "1",
    "2.5",
    "0",
    "1e300",
    '"Done"',
    '""',
    '">5"',
    '"*"',
    "TRUE",
    "[Price]",
    "[Note]",
    "[Due date]",
    "[Paid]",
    "[Status]",
    "[Tags]",
    "[Spec]",
    "[Waits for]",
    "[Tasks]",
    "[Total]",
    "[Title]",
    "ALL([Tasks])",
    "ALL([Specs]).[Budget]",
    "[Spec].[Tasks]",
    "[Waits for].[Price]",
    "[Waits for].[Status]",
    "[Waits for].[Due date]",
    ".[Price]",
    "[",
    "]",
    '"',
    "#",
    ...[
      "SUM",
      "MIN",
      "IF",
      "IFS",
      "AND",
      "NOT",
      "FILTER",
      "COUNTIF",
      "SUMIF",
      "COUNTA",
      "DATE",
      "EDATE",
      "LEFT",
      "SUBSTITUTE",
      "TEXTJOIN",
      "ROUND",
      "MOD",
      "IFERROR",
      "ISBLANK",
      "WEEKDAY",
      "SWITCH",
      "ROUNDUP",
      "TEXT",
    ].map((name) => `${name}(`),
    "TODAY()",
    ")",
    ")",
    ",",
    ",",
  ];
  const work = workOut(sourceOf(rows));
  let worked = 0;
  for (let count = 0; count < 20_000; count += 1) {
    const line = Array.from({ length: 1 + upTo(9) }, () => parts[upTo(parts.length)]).join("");
    formulas.suggest(line, upTo(line.length + 1), place);
    const { formula } = formulas.read(line, place);
    if (!formula) continue;
    worked += 1;
    // What is shown of it is the same Formula again.
    const again = formulas.read(formula.line, place).formula;
    if (again?.stored !== formula.stored) throw new Error(`${line} became ${formula.line}`);
    for (const page of ["t1", "t2", "empty"]) {
      const { value, error } = work(formula, page);
      const kind =
        value === null || error ? formula.kind : Array.isArray(value) ? "pages" : typeof value;
      const wanted =
        { date: "string", text: "string", checkbox: "boolean" }[formula.kind as string] ??
        formula.kind;
      if (kind !== wanted && kind !== formula.kind)
        throw new Error(`${line} gave ${String(value)}`);
    }
  }
  expect(worked).toBeGreaterThan(500);
});

/** So many Tasks of one Spec, which all wait for one another. */
const taskPages = (count: number): Source => {
  const pages = Array.from({ length: count }, (_, index) => `t${index}`);
  return {
    today: "2026-12-28",
    title: () => null,
    value: (_, property) =>
      property === "hours" ? 1 : property === "spec" ? "s" : property === "waits" ? pages : null,
    linksTo: () => pages,
    rows: () => pages,
  };
};

function soon<Result>(does: () => Result): Result {
  const start = performance.now();
  const result = does();
  expect(performance.now() - start).toBeLessThan(2000);
  return result;
}

describe("Formulas that read Formulas on a great many Pages", () => {
  const spec: DatabaseSetup = {
    id: "specs",
    name: "Specs",
    properties: [{ id: "count", name: "Count", type: "number" }],
  };
  const tasksWith = (...lines: [id: string, formula: string][]): DatabaseSetup[] => [
    spec,
    {
      id: "tasks",
      name: "Tasks",
      properties: [
        { id: "hours", name: "Hours", type: "number" },
        { id: "spec", name: "Spec", type: "pages", linksTo: "specs", single: true },
        { id: "waits", name: "Waits for", type: "pages", linksTo: "tasks" },
        ...lines.map(([id, formula]) => ({ id, name: id, type: "formula" as const, formula })),
      ],
    },
  ];
  const tooMuch = { error: "#CALC!", why: "It reads too many values to be worked out." };
  const share = tasksWith([
    "Share",
    "{property:hours}/SUM({property:spec}.{linked:spec}.{property:hours})",
  ]);

  test("have one limit together", () => {
    const given = giving("specs", taskPages(25_000), share);
    expect(soon(() => given.whole("SUM([Tasks].[Share])", "s"))).toEqual(tooMuch);
    // Asked again it is known, and what reads less still has all there is to spend.
    expect(soon(() => given.whole("SUM([Tasks].[Share])", "s"))).toEqual(tooMuch);
    expect(given("SUM([Tasks].[Hours])", "s")).toBe(25_000);
    expect(giving("specs", taskPages(100), share)("SUM([Tasks].[Share])", "s")).toBe(1);
  });

  test.each([
    "IFERROR([Far],0)",
    "IFERROR([Waits for].[Far],0)",
    "COUNT([Waits for].[Far])",
    'COUNTIF([Waits for].[Far],">0")',
    'SUMIF([Waits for].[Far],">0",[Waits for].[Hours])',
    "IFERROR([Near],0)",
  ])("say so at the top, past %s", (line) => {
    const steps = Array.from({ length: 4 }, () => "{property:waits}").join(".");
    const far = tasksWith(["Far", `COUNTA(${steps})`], ["Near", "IFERROR({property:Far},0)"]);
    const wide = line.includes("IFERROR([Waits") ? `SUM(${line})` : line;
    expect(giving("tasks", taskPages(100), far).whole(wide, "t0")).toEqual(tooMuch);
  });

  test("lists that are known already count each time they are gone through", () => {
    const everyone = tasksWith(["All", "{property:waits}"]);
    const given = giving("tasks", taskPages(1000), everyone);
    expect(soon(() => given.whole("COUNTA([Waits for].[Waits for].[All])", "t0"))).toEqual(tooMuch);
    expect(given("COUNTA([Waits for].[All])", "t0")).toBe(1_000_000);
  });
});
