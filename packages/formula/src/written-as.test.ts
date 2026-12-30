// TEXT, as tables: a value, its pattern, and what Excel shows for them.

import { expect, test } from "vitest";
import { giving } from "./testing/sample.ts";

const given = giving("tasks");
const quoted = (text: string) => `"${text.replaceAll('"', '""')}"`;

test.each([
  [1234.567, "0", "1235"],
  [1234.567, "0.00", "1234.57"],
  [1234.5, "#,##0.00", "1,234.50"],
  [1_234_567, "#,##0", "1,234,567"],
  [12, "#,##0", "12"],
  [5, "000", "005"],
  [5, "0,000", "0,005"],
  [0, "#", null],
  [0, "0", "0"],
  [0.5, "#.##", ".5"],
  [5, "#.##", "5."],
  [5.25, "0.0##", "5.25"],
  [5, "0.0##", "5.0"],
  [0.256, "0%", "26%"],
  [0.256, "0.0%", "25.6%"],
  [1_234_567, "0.0,,", "1.2"],
  [12_500, '0.0,"k"', "12.5k"],
  [1.005, "0.00", "1.01"],
  [2.5, "0", "3"],
  [-2.5, "0", "-3"],
  [1e20, "#,##0", "100,000,000,000,000,000,000"],
  [1e-20, "0.00", "0.00"],
  [0.07, "0.00000000000000000000", "0.07000000000000000000"],
  [999.996, "0.00", "1000.00"],
  // What stands for itself, in quotes or behind a \, and signs of money without either.
  [312, "€0", "€312"],
  [312, "0.00 €", "312.00 €"],
  [312, '"Left: "0 "of 500"', "Left: 312 of 500"],
  [312, "0 \\k\\g", "312 kg"],
  // A language has its own signs for the thousands and the point. Excel asks the computer.
  [1234.5, "#,##0.00 [$€-407]", "1.234,50 €"],
  [1234.5, "[$-de-DE]#,##0.00 €", "1.234,50 €"],
  [-0.5, "0.0# [$€-de-DE]", "-0,5 €"],
  [1234.5, "[$$-en-US]#,##0.00", "$1,234.50"],
  [123_456_789, "000-00-0000", "123-45-6789"],
  // Below 0, and 0 itself, can have parts of their own.
  [-5, "0", "-5"],
  [-5, "0;(0)", "(5)"],
  [5, "0;(0)", "5"],
  [0, '0;-0;"none"', "none"],
  // Not as Excel, which leaves the minus: nobody writes one before 0.
  [-0.001, "0.00", "0.00"],
])("the number %j as %s is %j", (number, pattern, wanted) => {
  expect(given(`TEXT(${number},${quoted(pattern)})`)).toBe(wanted);
});

test.each([
  ["dd.mm.yyyy", "03.01.2027"],
  ["d.m.yy", "3.1.27"],
  ["DD/MM/YYYY", "03/01/2027"],
  ["yyyy-mm", "2027-01"],
  ["mmmm yyyy", "January 2027"],
  ["ddd d mmm", "Sun 3 Jan"],
  ["dddd, d mmmm", "Sunday, 3 January"],
  ["mmmmm", "J"],
  ['"week of" d mmm', "week of 3 Jan"],
  ["[$-de-DE]mmmm yyyy", "Januar 2027"],
  ["[$-407]dddd, d. mmmm yyyy", "Sonntag, 3. Januar 2027"],
  ["[$-fr-FR]mmmm", "janvier"],
])("3 January 2027 as %s is %j", (pattern, wanted) => {
  expect(given(`TEXT(DATE(2027,1,3),${quoted(pattern)})`)).toBe(wanted);
});

test("a list gives a text for each, an empty value none", () => {
  expect(given('TEXTJOIN(" ",TRUE,TEXT([Waits for].[Due date],"d.m."))', "t2")).toBe(
    "20.12. 28.12.",
  );
  expect(given('TEXT([Due date],"yyyy")', "empty")).toBe(null);
  expect(given('TEXT([Price],"")')).toBe(null);
});

test.each([
  ['TEXT(1,"0"&"x")', "“x” means nothing in the pattern of a number."],
  ['TEXT(1,"0;0;0"&";0")', "A number's pattern has three parts at most."],
  ['TEXT(1,"0 "&"[Red]")', "[Red] means nothing in a pattern."],
  [`TEXT(1,"0 """&"kg")`, "A text in this pattern has no quote at its end."],
  ['TEXT(TODAY(),"[$-nowhere-at-all]"&"d")', "There is no language called nowhere-at-all."],
])("%s says what is wrong once it is worked out", (line, why) => {
  const { error, why: said } = given.whole(line);
  expect(error).toBe("#VALUE!");
  expect(said?.slice(0, why.length)).toBe(why);
});
