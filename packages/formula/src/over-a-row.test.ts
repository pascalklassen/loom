// Lines over a row's own Properties, as tables: the line, and what it gives for
// a Task of testing/sample.ts, the first one unless it says otherwise.

import { describe, expect, test } from "vitest";
import { giving } from "./testing/sample.ts";

const given = giving("tasks");
const empty = (line: string) => given(line, "empty");

test.each([
  ["1+2*3", 7],
  ["(1+2)*3", 9],
  ["=1+1", 2],
  ["7-2-1", 4],
  ["8/2/2", 2],
  [".5+1.25", 1.75],
  ["1.5E+3+1e2", 1600],
  // As Excel has them, and not every other language.
  ["-2^2", 4],
  ["2^3^2", 64],
  ["2^-1", 0.5],
  ["10%*200", 20],
  ["--5", 5],
  ["-----5", -5],
  ["7%", 0.07],
  ["10%%", 0.001],
  ["-5% %*1000", -0.5],
  [`5${"%".repeat(8000)}`, 0],
  ["[Price]*[Amount]", 20],
  ["[price] * [ AMOUNT ]", 20],
  // 15 digits, so that nobody sees what a computer makes of 0.1.
  ["0.1+0.2", 0.3],
  ["0.1+0.2-0.3", 0],
  ["0.1+0.2=0.3", true],
  ["0.1+0.2>0.3", false],
  ["1234567890123456789", 1_234_567_890_123_460_000],
  ["-1234567890123456789", -1_234_567_890_123_460_000],
  // A tick counts as 1.
  ["[Paid]+1", 2],
  ["[Paid]*[Price]", 10],
])("%s gives %j", (line, value) => {
  expect(given(line)).toEqual(value);
});

test.each([
  ["SUM([Price],[Amount],1)", 13],
  ["AVERAGE([Price],[Amount])", 6],
  ["MIN([Price],[Amount])", 2],
  ["MAX([Price],[Amount])", 10],
  ["ROUND(2.5,0)", 3],
  ["ROUND(-2.5,0)", -3],
  ["ROUND(1.005,2)", 1.01],
  ["ROUND(1234.5,-2)", 1200],
  ["ROUND(49,-2)", 0],
  ["ROUND(0.00000012,7)", 1e-7],
  ["ROUND(1e300,2)", 1e300],
  ["ROUND(5,400)", 5],
  ["ROUND(5,-400)", 0],
  ["ROUNDUP(3.2,0)", 4],
  ["ROUNDUP(-3.2,0)", -4],
  ["ROUNDUP(2.71441,3)", 2.715],
  ["ROUNDUP(31415.9,-2)", 31500],
  // What only the 16th digit has over 0.3 is nothing to go up for.
  ["ROUNDUP(0.1+0.2,1)", 0.3],
  ["ROUNDUP(4,0)", 4],
  ["ROUNDDOWN(3.9,0)", 3],
  ["ROUNDDOWN(-3.9,0)", -3],
  ["ROUNDDOWN(1.005,2)", 1],
  ["ROUNDDOWN(5,-400)", 0],
  ["ABS(-3)", 3],
  ["MOD(7,3)", 1],
  ["MOD(-7,3)", 2],
  ["MOD(7,-3)", -2],
  ["MOD(5.5,2)", 1.5],
  ["MOD(-6,3)", 0],
  // Whole numbers however large, as far as a computer has them.
  ["MOD(1e16,3)", 1],
  ["MOD(-1e16,3)", 2],
  ["MOD(1000000000000001,3)", 2],
  ["MOD(1e300,7)", 1],
  // Never less than 0 nor more than the divisor,
  ["MOD(9007199254740991,0.7)", 0.0714285714285714],
  // and nothing where only the 16th digit says otherwise.
  ["MOD(1,0.1)", 0],
  ["MOD(0.3,0.1)", 0],
  ["MOD(-0.3,0.1)", 0],
  ["MOD(4.1,0.1)", 0],
])("%s gives %j", (line, value) => {
  expect(given(line)).toEqual(value);
});

test.each([
  ['IF([Price]>2,"high","low")', "high"],
  ['IF([Price]>20,"high","low")', "low"],
  ['IFS([Price]>20,"high",[Price]>5,"fair",TRUE,"low")', "fair"],
  ['SWITCH([Status],"Open","⚪","Done","🟢","🟡")', "🟢"],
  ['SWITCH([Status],"Open","⚪","Doing","🟡","none")', "none"],
  ['SWITCH([Price],[Amount],"two",10,"ten")', "ten"],
  ['SWITCH(TRUE,[Price]>20,"high",[Price]>5,"fair")', "fair"],
  // Only what is asked for is worked out.
  ["SWITCH(1,1,2,2,1/0)", 2],
  ["AND([Price]>2,[Amount]>1)", true],
  ["AND([Price]>2,[Amount]>2)", false],
  ["OR([Price]>20,[Amount]>1)", true],
  ["OR([Price]>20,[Amount]>2)", false],
  ["NOT([Paid])", false],
  ["not(false)", true],
  ["ISBLANK([Note])", false],
  ["IFERROR([Price]/0,-1)", -1],
  ["IFERROR([Price]/[Amount],-1)", 5],
  ['[Status]="Done"', true],
  ['"done"=[Status]', true],
  ['[Status]<>"Done"', false],
  ["[Paid]=TRUE", true],
  ["[Status]", "Done"],
  ['OR([Tags]="home")', true],
  ['OR([Tags]="work")', false],
  ['COUNTIF([Tags],"urgent")>0', true],
  // Capitals don't count, and ß is ss.
  ['"apple"="APPLE"', true],
  ['"Straße"="STRASSE"', true],
  ['"a"<"B"', true],
  ['"Ä"<"b"', true],
  ['"b">"a"', true],
  ['"a"<="A"', true],
])("%s gives %j", (line, value) => {
  expect(given(line)).toEqual(value);
});

test.each([
  ['[Note]&", "&[Title]', "Hello, T1"],
  ['"a"&1&TRUE', "a1TRUE"],
  ['1/3&""', "0.333333333333333"],
  ['1E+21&""', "1E+21"],
  ['1E-9&""', "1E-09"],
  ['0.1+0.2&""', "0.3"],
  ['[Due date]&""', "2026-12-20"],
  ['"Say ""hi"""', 'Say "hi"'],
])("%s gives %j", (line, value) => {
  expect(given(line)).toEqual(value);
});

// The table under "Empty values" in https://github.com/pascalklassen/loom/issues/29,
// row by row, over a Task that has nothing filled in.
describe("an empty value", () => {
  test.each([
    "[Price]+1",
    "1-[Price]",
    "[Price]*2",
    "2/[Price]",
    "[Price]/2",
    "[Price]^2",
    "2^[Price]",
  ])("makes %s empty", (line) => expect(empty(line)).toBeNull());
  test.each(["-[Price]", "[Price]%", "[Due date]+7", "[Due date]-[Begin]"])(
    "makes %s empty as well",
    (line) => expect(empty(line)).toBeNull(),
  );
  test("is skipped by SUM", () => expect(empty("SUM([Price],2,[Amount],3)")).toBe(5));
  test.each([
    "[Price]<1",
    "[Price]>-1",
    "[Price]<=0",
    "[Price]>=0",
    "[Due date]<TODAY()",
    "[Due date]>TODAY()",
    '[Note]<"z"',
    "[Price]<=[Amount]",
  ])("never makes %s true", (line) => expect(empty(line)).toBe(false));
  test.each([
    ["[Price]=[Amount]", true],
    ["[Price]=0", false],
    ["[Price]<>0", true],
    ["[Price]<>[Amount]", false],
    ['[Note]=""', true],
    ['[Price]=""', true],
    ['[Due date]=""', true],
    ['[Status]=""', true],
    ['[Status]<>"Done"', true],
  ])("equals only empty: %s is %j", (line, value) => expect(empty(line)).toBe(value));
  test("is what IF without an else gives", () => {
    expect(given("IF([Price]>100,1)")).toBeNull();
    expect(given('IF([Price]>100,[Price],"")')).toBeNull();
  });
  test("is SUM of nothing 0", () => expect(empty("SUM([Price])")).toBe(0));
  test("is AVERAGE of nothing #DIV/0!", () => {
    expect(empty("AVERAGE([Price])")).toBe("#DIV/0!");
    expect(empty("AVERAGE([Price],4)")).toBe(4);
  });
  test("is MIN and MAX of nothing empty", () => {
    expect(empty("MIN([Price])")).toBeNull();
    expect(empty("MAX([Due date],[Begin])")).toBeNull();
    expect(empty("MIN([Price],4)")).toBe(4);
  });

  // What the table leaves open. Without a value there is no answer, and nothing
  // is true that nobody said.
  test.each([
    ["ROUND([Price],2)", null],
    ["YEAR([Due date])", null],
    ["EDATE([Due date],1)", null],
    ["LEFT([Note],2)", null],
    ["LEN([Note])", 0],
    ['[Note]&""', null],
    ['"a"&[Note]&[Price]', "a"],
    ["ISBLANK([Note])", true],
    ["ISBLANK([Tags])", true],
    ["ISBLANK([Price]*2)", true],
    ["[Paid]", false],
    ["ISBLANK([Paid])", false],
    ["IF([Spec].[Budget]>1,1,2)", 2],
    ["AND([Paid],TRUE)", false],
    ["NOT([Paid])", true],
    ['AND([Tags]="home")', false],
    ['OR([Tags]="home")', false],
    ["IFERROR([Price]/0,1)", null],
    ["[Status]", null],
  ])("makes %s %j", (line, value) => expect(empty(line)).toEqual(value));
});

test.each([
  ["1/0", "#DIV/0!", "It divides by 0."],
  ["MOD(1,0)", "#DIV/0!", "It divides by 0."],
  ["0^-1", "#DIV/0!", "It divides by 0."],
  ["0^0", "#NUM!", "No number is the answer to this power."],
  ["(-8)^(1/3)", "#NUM!", "No number is the answer to this power."],
  ["10^400", "#NUM!", "The number gets too large."],
  ["1e300*1e300", "#NUM!", "The number gets too large."],
  ['IFS(1>2,"a",2>3,"b")', "#N/A", "None of the conditions in IFS is true."],
  ['SWITCH(3,1,"a",2,"b")', "#N/A", "The value is none of those in SWITCH."],
  ['SWITCH(1/0,1,"a","b")', "#DIV/0!", "It divides by 0."],
  ["LEFT([Note],-1)", "#VALUE!", "It asks for fewer than 0 characters."],
  ["DATE(2026,1,99999999)", "#NUM!", "There is no such day between the years 1 and 9999."],
  // What can't be worked out goes through whatever reads it.
  ["1+1/0", "#DIV/0!", "It divides by 0."],
  ["SUM(1,1/0)", "#DIV/0!", "It divides by 0."],
  ["IF(1/0>1,1,2)", "#DIV/0!", "It divides by 0."],
  ["OR(TRUE,1/0=1)", "#DIV/0!", "It divides by 0."],
  ['1/0&"x"', "#DIV/0!", "It divides by 0."],
])("%s can't be worked out: %s, %s", (line, code, why) => {
  expect(given.whole(line)).toEqual({ error: code, why });
});

test("only the way that is taken is worked out", () => {
  expect(given("IF([Amount]=0,0,[Price]/[Amount])")).toBe(5);
  expect(given("IF(TRUE,1,1/0)")).toBe(1);
  expect(given("IFS(TRUE,1,1/0=1,2)")).toBe(1);
});
