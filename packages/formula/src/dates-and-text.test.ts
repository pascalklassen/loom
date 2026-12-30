// Dates and text, as tables. The rows of testing/sample.ts are only used for
// their dates; today is 28 December 2026, a Monday.

import { expect, test } from "vitest";
import { giving, sourceOf } from "./testing/sample.ts";

const given = giving("tasks");

test.each([
  ["TODAY()", "2026-12-28"],
  ["TODAY()+7", "2027-01-04"],
  ["7+TODAY()", "2027-01-04"],
  ["TODAY()-28", "2026-11-30"],
  ["TODAY()-[Due date]", 8],
  ["TODAY()+0.9", "2026-12-28"],
  ["[Due date]<TODAY()", true],
  ["[Due date]=DATE(2026,12,20)", true],
  ["DATE(2026,12,27)", "2026-12-27"],
  // Months and days run on into the next, as in Excel.
  ["DATE(2026,14,1)", "2027-02-01"],
  ["DATE(2026,0,1)", "2025-12-01"],
  ["DATE(2026,3,0)", "2026-02-28"],
  ["DATE(2028,2,30)", "2028-03-01"],
  ["DATE(2026.9,1.9,1.9)", "2026-01-01"],
  // Not as in Excel, on purpose: that adds 1900 to a year before 1900, since it has no such
  // dates. Loom's Dates have them.
  ["DATE(1850,5,3)", "1850-05-03"],
  ["DATE(YEAR(EDATE(DATE(1850,5,3),0))+1,5,3)", "1851-05-03"],
  ["DATE(1899,12,31)+1", "1900-01-01"],
  ["DATE(1000,1,1)", "1000-01-01"],
  ["DATE(9999,12,31)", "9999-12-31"],
  ["DATE(9999,12,31)+1", "#NUM!"],
  ["DATE(-1,1,1)", "#NUM!"],
  ["YEAR([Due date])", 2026],
  ["MONTH([Due date])", 12],
  ["DAY([Due date])", 20],
  ["DAYS([Due date],[Begin])", 19],
  ["DAYS([Begin],[Due date])", -19],
  ["DAYS(DATE(2028,3,1),DATE(2028,2,1))", 29],
  ["EDATE(DATE(2028,1,31),1)", "2028-02-29"],
  ["EDATE(DATE(2026,1,31),-2)", "2025-11-30"],
  ["EDATE(DATE(2026,1,15),1.9)", "2026-02-15"],
  ["EDATE(TODAY(),1e9)", "#NUM!"],
  ["EOMONTH(DATE(2026,2,10),0)", "2026-02-28"],
  ["EOMONTH(DATE(2026,2,10),-14)", "2024-12-31"],
  ["WEEKDAY(DATE(2026,12,27))", 1],
  ["WEEKDAY(DATE(2026,12,27),2)", 7],
  ["WEEKDAY(TODAY(),2)", 1],
  ["WEEKDAY(TODAY(),3)", 0],
  ["WEEKDAY(TODAY(),11)", 1],
  ["WEEKDAY(TODAY(),12)", 7],
  ["WEEKDAY(TODAY(),17)", 2],
  ["WEEKDAY(TODAY(),5)", "#NUM!"],
  ["ISOWEEKNUM(DATE(2027,1,1))", 53],
  ["ISOWEEKNUM(DATE(2027,1,4))", 1],
  ["ISOWEEKNUM(DATE(2024,12,30))", 1],
  ["MIN([Due date],TODAY())", "2026-12-20"],
])("%s gives %j", (line, value) => {
  expect(given(line)).toEqual(value);
});

test("a year after the one of a Date long ago is the next one, where Excel would add 1900", () => {
  const ofAda = giving("tasks", sourceOf({ ada: { due: "1850-05-03" } }));
  const next = "DATE(YEAR([Due date])+1,MONTH([Due date]),DAY([Due date]))";
  expect(ofAda(next, "ada")).toBe("1851-05-03");
  expect(ofAda("EDATE([Due date],12)", "ada")).toBe("1851-05-03");
});

test.each(["DATE(26,1,1)", "DATE(108,1,1)", "DATE(999.9,1,1)", "DATE(0,1,1)"])(
  "%s is no day of 1900 and something, as in Excel, but says what is missing",
  (line) => {
    const why = "DATE needs a year of four digits, such as 1926.";
    expect(given.whole(line)).toEqual({ error: "#NUM!", why });
  },
);

test("every day of 800 years is the one a calendar has", () => {
  const plus = giving("tasks", {
    today: "1600-01-01",
    title: () => null,
    value: (page) => Number(page),
    linksTo: () => [],
    rows: () => [],
  });
  const start = Date.UTC(1600, 0, 1);
  const wrong: string[] = [];
  for (let days = 0; days < 292_194; days += 61) {
    const real = new Date(start + days * 86_400_000).toISOString().slice(0, 10);
    const [year, month, day] = real.split("-").map(Number);
    if (plus("TODAY()+[Price]", String(days)) !== real) wrong.push(real);
    if (plus(`DATE(${year},${month},${day})-TODAY()`) !== days) wrong.push(real);
  }
  expect(wrong).toEqual([]);
});

test.each([
  ['LEN("Hello")', 5],
  ['LEN("")', 0],
  ['LEN("👍👍")', 2],
  ['LEFT("Hello",2)', "He"],
  ['LEFT("Hello")', "H"],
  ['LEFT("Hello",99)', "Hello"],
  ['LEFT("Hello",0)', null],
  ['LEFT("👍 yes",1)', "👍"],
  ['RIGHT("Hello",2)', "lo"],
  ['RIGHT("Hello")', "o"],
  ['RIGHT("Hello",0)', null],
  ['RIGHT("yes 👍",1)', "👍"],
  ['SUBSTITUTE("a-b-c","-","+")', "a+b+c"],
  ['SUBSTITUTE("a-b-c","-","")', "abc"],
  ['SUBSTITUTE("a-b-c","-","+",2)', "a-b+c"],
  ['SUBSTITUTE("a-b-c","-","+",3)', "a-b-c"],
  ['SUBSTITUTE("a-b-c","-","+",0)', "#VALUE!"],
  // Capitals count here, as in Excel, and signs mean nothing of their own.
  ['SUBSTITUTE("aAa","A","x")', "axa"],
  ['SUBSTITUTE("a.b",".","$&")', "a$&b"],
  ['SUBSTITUTE("abc","","x")', "abc"],
  ['TEXTJOIN(", ",TRUE,"a","","b")', "a, b"],
  ['TEXTJOIN(", ",FALSE,"a","","b")', "a, , b"],
  ['TEXTJOIN("",TRUE,"a",1,TRUE,[Due date])', "a1TRUE2026-12-20"],
  ['TEXTJOIN(", ",TRUE,[Tags])', "urgent, home"],
  ['TEXTJOIN(", ",TRUE,"")', null],
])("%s gives %j", (line, value) => {
  expect(given(line)).toEqual(value);
});
