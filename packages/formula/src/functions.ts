// Loom's functions: Excel's names, order of values and answers. What an empty
// value does is decided in https://github.com/pascalklassen/loom/issues/29.

import { criterion } from "./criteria.ts";
import type { Names } from "./names.ts";
import {
  kindInWords,
  oneKind,
  perPageToo,
  severalOf,
  sharedRows,
  wants,
  wayTo,
  whatItIs,
  type Part,
} from "./parts.ts";
import { tieTexts } from "./tied.ts";
import type { Node } from "./tree.ts";
import {
  asText,
  comparing,
  dayInMonth,
  dayOf,
  Failed,
  failures,
  isUntold,
  lastOfMonth,
  longestText,
  madeText,
  passedOn,
  SeveralPages,
  type KindName,
  type One,
  type Value,
} from "./values.ts";
import { listOf, together, type Run, type Work } from "./work.ts";
import { noPattern, patternOf } from "./written-as.ts";
import { Wrong } from "./wrong.ts";

export interface FunctionArgument {
  name: string;
  optional?: true;
  /** It and those after it can come again and again. */
  repeats?: true;
}
export interface FunctionHelp {
  name: string;
  group: "Numbers" | "Lists" | "Logic" | "Dates" | "Text";
  arguments: readonly FunctionArgument[];
  /** What it gives, in a sentence. */
  about: string;
  example: string;
}

/** One use of a function in a line. */
interface Call {
  name: string;
  node: Node;
  args: readonly Part[];
  /** The kind of each value, before it is checked: a text can mean a Choice's value. */
  names: Names;
  line: string;
}
type Given = Pick<Part, "kind" | "run" | "ways" | "perPage">;
interface LoomFunction extends FunctionHelp {
  give: (call: Call) => Given;
}

const again = (name: string): FunctionArgument => ({ name, repeats: true });
const maybe = (name: string): FunctionArgument => ({ name, optional: true });
const plain = (name: string): FunctionArgument => ({ name });

const wordsOf = ({ node, line }: Call) => line.slice(node.from, node.to);

type Filled = Exclude<One, Failed>;

/**
 * One that turns single values into one, and a list into a list. Without a value
 * it needs, it gives none; `bare` takes empty values as they are.
 */
function single<Values extends unknown[]>(
  wanted: readonly KindName[],
  gives: KindName,
  one: (values: Values) => One,
  bare = false,
): LoomFunction["give"] {
  return ({ name, args }) => {
    args.forEach((part, index) => wants(name, [wanted[index]!], part));
    const work = one as unknown as (values: Filled[]) => One;
    const each = bare ? work : (all: Filled[]) => (all.includes(null) ? null : work(all));
    return perPageToo(args, (parts) => {
      const runs = parts.map(({ run }) => run);
      return {
        kind: { of: gives, many: sharedRows(parts) },
        run: (at, page) =>
          together(
            at,
            runs.map((run) => run(at, page)),
            each,
          ),
      };
    });
  };
}

/** Goes through every filled value of every argument; the first that failed ends it. */
function eachOf(
  runs: readonly Run[],
  work: Work,
  page: string,
  see: (value: number | string | boolean, from: number) => void,
): Failed | undefined {
  for (const [from, run] of runs.entries()) {
    const values = listOf(run(work, page));
    work.spend(values.length);
    for (const value of values) {
      if (value instanceof Failed) return value;
      if (value !== null) see(value, from);
    }
  }
  return undefined;
}

function overNumbers(give: (sum: number, count: number) => One): LoomFunction["give"] {
  return ({ name, args }) => {
    for (const part of args) wants(name, ["number"], part);
    const runs = args.map(({ run }) => run);
    return {
      kind: { of: "number" },
      run: (work, page) => {
        let sum = 0;
        let count = 0;
        const failed = eachOf(runs, work, page, (value) => {
          sum += value as number;
          count += 1;
        });
        return failed ?? finite(give(sum, count));
      },
    };
  };
}

function furthest(way: 1 | -1): LoomFunction["give"] {
  return ({ name, args }) => {
    for (const part of args) wants(name, ["number", "date"], part);
    const kind = oneKind(args, "").of;
    const runs = args.map(({ run }) => run);
    return {
      kind: { of: kind },
      run: (work, page) => {
        let found: number | null = null;
        const failed = eachOf(runs, work, page, (value) => {
          if (found === null || (value as number) * way > found * way) found = value as number;
        });
        return failed ?? found;
      },
    };
  };
}

/** A condition is true only when something says so: neither empty nor nothing at all is. */
function conditions(all: boolean): LoomFunction["give"] {
  return ({ name, args }) => {
    for (const part of args) wants(name, ["checkbox"], part);
    const runs = args.map(({ run }) => run);
    return {
      kind: { of: "checkbox" },
      run: (work, page) => {
        let [count, held] = [0, 0];
        for (const run of runs) {
          const value = run(work, page);
          const values = Array.isArray(value) ? value : [value as One];
          work.spend(values.length);
          for (const one of values) {
            if (one instanceof Failed) return one;
            count += 1;
            if (one === true) held += 1;
          }
        }
        return all ? count > 0 && held === count : held > 0;
      },
    };
  };
}

function decides(name: string, part: Part) {
  if (part.kind.of !== "checkbox" && part.kind.of !== "nothing") {
    throw new Wrong(
      `${name} needs a condition, such as [Price]>2, and ${whatItIs(part)}.`,
      part.node,
    );
  }
  if (part.kind.many !== undefined) {
    throw new Wrong(
      `${name} decides once, and this has an answer for each of several Pages or values. AND or OR makes them one.`,
      part.node,
    );
  }
}

function needsList({ name, args }: Call): Part {
  const [list] = args;
  if (list!.kind.many === undefined && list!.kind.of !== "nothing") {
    throw new Wrong(`${name} picks from several values, and this is only one.`, list!.node);
  }
  return list!;
}

/** The values COUNTIF and SUMIF look at. One that is empty counts, a list that isn't there has none. */
function lookedAt({ kind }: Part, value: Value): readonly One[] {
  if (Array.isArray(value)) return value;
  return value === null && kind.many !== undefined ? [] : [value as One];
}

/** Whether IFERROR puts another value in: several Pages are one, as long as nothing is read through them. */
const isWrong = (one: One): boolean =>
  one instanceof Failed && !(one instanceof SeveralPages && one.pages);

/** Each Page by itself where one Property holds several. */
const eachPage = (values: readonly One[]): readonly One[] =>
  values.some((one) => one instanceof SeveralPages)
    ? values.flatMap((one) => (one instanceof SeveralPages && one.pages) || one)
    : values;

const finite = (value: One): One =>
  typeof value === "number" && !Number.isFinite(value) ? failures.tooLarge : value;

/** Moves the point, digit by digit as it is written. */
function shift(value: number, by: number): number {
  const [digits, power = "0"] = String(value).split("e");
  return Number(`${digits}e${Number(power) + by}`);
}

/** By the digits one sees: 1.005 to two is 1.01, as in Excel. `whole` is given what is above 0. */
const rounding =
  (whole: (value: number) => number) =>
  ([number, digits]: [number, number]): One => {
    const places = Math.trunc(digits);
    if (number === 0 || places > 300) return number;
    // Further to the left than any number goes: the first one there, if it goes up at all.
    const far = places < -308;
    if (far) return whole(Number.MIN_VALUE) === 0 ? 0 : failures.tooLarge;
    const shifted = shift(Number(Math.abs(number).toPrecision(15)), places);
    if (!Number.isFinite(shifted)) return number;
    return finite(Math.sign(number) * shift(whole(shifted), -places) + 0);
  };

/** What is left has the divisor's sign, as in Excel. */
function leftOver(number: number, by: number): number {
  const left = number % by;
  const whole = Number.isInteger(number) && Number.isInteger(by);
  // 0.3 isn't quite three times 0.1 to a computer, so one that only just fits, or just doesn't, fits.
  const off = Math.min(Math.abs(left), Math.abs(by) - Math.abs(left));
  if (left === 0 || (!whole && off <= Math.abs(number) * 1e-15 && off < Math.abs(by) * 1e-6)) {
    return 0;
  }
  return left < 0 === by < 0 ? left : left + by;
}

const datePart = (part: "year" | "month" | "day") =>
  single(["date"], "number", ([day]: [number]) => dayOf(day)[part]);

/** Monday is 0. */
const weekdayOf = (day: number) => (((day + 3) % 7) + 7) % 7;
function weekday([day, way = 1]: [number, number?]): One {
  const type = Math.trunc(way);
  // The day each way starts with, as Excel numbers the ways.
  const starts = type === 1 || type === 17 ? 6 : type === 2 || type === 3 ? 0 : type - 11;
  if (type < 1 || (type > 3 && type < 11) || type > 17) return failures.noWeekday;
  return ((weekdayOf(day) - starts + 7) % 7) + (type === 3 ? 0 : 1);
}

function isoWeek([day]: [number]): One {
  // A week belongs to the year its Thursday is in.
  const thursday = day - weekdayOf(day) + 3;
  const start = dayInMonth(dayOf(thursday).year, 1, 1) as number;
  return Math.floor((thursday - start) / 7) + 1;
}

function monthsOn([day, months]: [number, number]): One {
  const from = dayOf(day);
  const last = dayInMonth(from.year, from.month + Math.trunc(months));
  if (last instanceof Failed) return last;
  const there = dayOf(last);
  return dayInMonth(
    there.year,
    there.month,
    Math.min(from.day, lastOfMonth(there.year, there.month)),
  );
}

/** Whole letters, so that an emoji isn't cut in two. */
const lettersOf = (text: string) => (/[\uD800-\uDFFF]/.test(text) ? Array.from(text) : undefined);
function piece(text: string, count: number, end: boolean): One {
  const many = Math.trunc(count);
  if (many < 0) return failures.lessThanNone;
  const letters = lettersOf(text);
  const from = end ? Math.max(0, (letters ?? text).length - many) : 0;
  const to = end ? undefined : many;
  return madeText(letters ? letters.slice(from, to).join("") : text.slice(from, to));
}

function substituted([text, old, by, which]: [
  string | null,
  string | null,
  string | null,
  number?,
]): One {
  if (which === null) return null;
  if (which !== undefined && which < 1) return failures.noTurn;
  if (text === null || old === null) return text;
  const parts = text.split(old);
  const count = parts.length - 1;
  const instead = by ?? "";
  if (which !== undefined) {
    const turn = Math.trunc(which);
    if (turn > count) return text;
    return madeText(parts.slice(0, turn).join(old) + instead + parts.slice(turn).join(old));
  }
  // Counted before it is made: it can be longer than any memory.
  if (text.length + count * (instead.length - old.length) > longestText) return failures.tooLong;
  return madeText(parts.join(instead));
}

const all: LoomFunction[] = [
  {
    name: "SUM",
    group: "Numbers",
    arguments: [again("numbers")],
    about: "Adds up numbers. Empty ones are skipped.",
    example: "SUM([Tasks].[Hours])",
    give: overNumbers((sum) => sum),
  },
  {
    name: "AVERAGE",
    group: "Numbers",
    arguments: [again("numbers")],
    about: "The average of numbers. Empty ones don't count.",
    example: "AVERAGE([Tasks].[Hours])",
    give: overNumbers((sum, count) => (count === 0 ? failures.noAverage : sum / count)),
  },
  {
    name: "MIN",
    group: "Numbers",
    arguments: [again("numbers or dates")],
    about: "The smallest number, or the earliest date.",
    example: "MIN([Tasks].[Due date])",
    give: furthest(-1),
  },
  {
    name: "MAX",
    group: "Numbers",
    arguments: [again("numbers or dates")],
    about: "The largest number, or the latest date.",
    example: "MAX([Tasks].[Due date])",
    give: furthest(1),
  },
  {
    name: "ROUND",
    group: "Numbers",
    arguments: [plain("number"), plain("digits")],
    about: "Rounds a number to so many digits after the point.",
    example: "ROUND([Price]*1.19,2)",
    give: single(["number", "number"], "number", rounding(Math.round)),
  },
  {
    name: "ROUNDUP",
    group: "Numbers",
    arguments: [plain("number"), plain("digits")],
    about: "Rounds a number up to so many digits after the point, away from 0.",
    example: "ROUNDUP([Budget]/[Price],0)",
    give: single(["number", "number"], "number", rounding(Math.ceil)),
  },
  {
    name: "ROUNDDOWN",
    group: "Numbers",
    arguments: [plain("number"), plain("digits")],
    about: "Rounds a number down to so many digits after the point, towards 0.",
    example: "ROUNDDOWN([Price],0)",
    give: single(["number", "number"], "number", rounding(Math.floor)),
  },
  {
    name: "ABS",
    group: "Numbers",
    arguments: [plain("number")],
    about: "A number without its minus.",
    example: "ABS([Price]-[Budget])",
    give: single(["number"], "number", ([number]: [number]) => Math.abs(number)),
  },
  {
    name: "MOD",
    group: "Numbers",
    arguments: [plain("number"), plain("divisor")],
    about: "What is left over when a number is divided.",
    example: "MOD([Amount],12)",
    give: single(["number", "number"], "number", ([number, by]: [number, number]) => {
      return by === 0 ? failures.divides : leftOver(number, by);
    }),
  },
  {
    name: "ALL",
    group: "Lists",
    arguments: [plain("Database")],
    about: "Every row of a Database, whether it links here or not. A dot reads a Property of each.",
    example: "SUM(ALL([Tasks]).[Hours])",
    // Not a function to the rest of the language, as it takes a name and no value (`all` in tree.ts).
    give: ({ node }) => {
      throw new Wrong("ALL needs the name of a Database in [ ]: ALL([Tasks]).", node);
    },
  },
  {
    name: "COUNT",
    group: "Lists",
    arguments: [again("numbers or dates")],
    about: "How many numbers or dates there are.",
    example: "COUNT([Tasks].[Hours])",
    give: ({ name, args }) => {
      for (const part of args) {
        const { of } = part.kind;
        if (of === "number" || of === "date" || of === "nothing") continue;
        throw new Wrong(
          `${name} counts numbers and dates, and ${whatItIs(part)}. COUNTA counts everything.`,
          part.node,
        );
      }
      return counted(args, (value) => !(value instanceof Failed));
    },
  },
  {
    name: "COUNTA",
    group: "Lists",
    arguments: [again("values")],
    about: "How many Pages or values there are. Empty ones don't count.",
    example: "COUNTA([Tasks])",
    give: ({ args }) => counted(args, () => true),
  },
  {
    name: "COUNTIF",
    group: "Lists",
    arguments: [plain("values"), plain("wanted")],
    about: 'How many values are the wanted one, or fit one such as ">5".',
    example: 'COUNTIF([Tasks].[Status],"Done")',
    give: ({ name, args, names }) => {
      const [list, wanted] = args as [Part, Part];
      const fits = criterion(name, list, wanted, names);
      return {
        kind: { of: "number" },
        run: (work, page) => {
          const test = fits(work, page);
          if (test instanceof Failed) return test;
          const values = eachPage(lookedAt(list, list.run(work, page)));
          work.spend(values.length);
          let count = 0;
          for (const one of values) {
            if (isUntold(one)) return one;
            if (!(one instanceof Failed) && test(one)) count += 1;
          }
          return count;
        },
      };
    },
  },
  {
    name: "SUMIF",
    group: "Lists",
    arguments: [plain("values"), plain("wanted"), maybe("numbers")],
    about: "Adds up the numbers of those whose value is the wanted one.",
    example: 'SUMIF([Tasks].[Status],"Done",[Tasks].[Hours])',
    give: ({ name, args, names }) => {
      const [list, wanted, sums = list] = args as [Part, Part, Part?];
      const fits = criterion(name, list, wanted, names);
      wants(name, ["number"], sums);
      if (list.kind.many === undefined && sums.kind.many !== undefined) {
        throw new Wrong(
          `${name} adds up one number for each value. Here is one value, and ${whatItIs(sums)}.`,
          sums.node,
        );
      }
      sharedRows([list, sums]);
      return {
        kind: { of: "number" },
        run: (work, page) => {
          const test = fits(work, page);
          if (test instanceof Failed) return test;
          const values = lookedAt(list, list.run(work, page));
          const added = sums.run(work, page);
          work.spend(values.length);
          let sum = 0;
          for (const [index, one] of values.entries()) {
            // Of several Pages one may be the wanted one, and another not.
            if (one instanceof SeveralPages) return passedOn(one);
            if (one instanceof Failed || !test(one)) continue;
            const number: One = Array.isArray(added) ? (added[index] ?? null) : (added as One);
            if (number instanceof Failed) return number;
            sum += (number as number | null) ?? 0;
          }
          return finite(sum);
        },
      };
    },
  },
  {
    name: "FILTER",
    group: "Lists",
    arguments: [plain("values"), plain("condition"), maybe("if there are none")],
    about: "Only those Pages or values for which a condition is true.",
    example: 'FILTER([Tasks],[Tasks].[Status]<>"Done")',
    give: (call) => {
      const { args, line } = call;
      const list = needsList(call);
      const [, asked, otherwise] = args as [Part, Part, Part?];
      // Pages are picked by whether they have a tag, and Tags by which one they are.
      const { perPage } = asked;
      const isOfPages = perPage && perPage.kind.many === list.kind.many;
      const condition = isOfPages ? { ...asked, ...perPage } : asked;
      const { of, many } = condition.kind;
      if (many === undefined || (of !== "checkbox" && of !== "number")) {
        throw new Wrong(
          'FILTER needs a condition about each of them, such as [Tasks].[Status]="Done".',
          condition.node,
        );
      }
      sharedRows([list, condition]);
      const ways = otherwise ? [list, otherwise] : [list];
      const picked = line.slice(condition.node.from, (otherwise ?? condition).node.to);
      return {
        kind: { ...oneKind(ways, ""), many: `${list.kind.many} if ${picked}` },
        ways,
        run: (work, page) => {
          const values = list.run(work, page);
          const held = condition.run(work, page);
          if (values instanceof Failed) return values;
          if (held instanceof Failed) return held;
          const [from, tests] = [listOf(values), listOf(held)];
          work.spend(from.length);
          const kept: One[] = [];
          for (const [index, value] of from.entries()) {
            const test = tests[index] ?? null;
            if (test instanceof Failed) return test;
            if (test !== null && test !== false && test !== 0) kept.push(value);
          }
          return kept.length === 0 && otherwise ? otherwise.run(work, page) : kept;
        },
      };
    },
  },
  {
    name: "IF",
    group: "Logic",
    arguments: [plain("condition"), plain("then"), maybe("else")],
    about: "One value when a condition is true, and another when it isn't.",
    example: 'IF([Price]>100,"high","low")',
    give: (call) => {
      const [condition, then, otherwise] = call.args as [Part, Part, Part?];
      decides(call.name, condition);
      const ways = otherwise ? [then, otherwise] : [then];
      return {
        kind: oneKind(ways, wordsOf(call)),
        ways,
        run: (work, page) => {
          const held = condition.run(work, page) as One;
          if (held instanceof Failed) return held;
          return held === true ? then.run(work, page) : (otherwise?.run(work, page) ?? null);
        },
      };
    },
  },
  {
    name: "IFS",
    group: "Logic",
    arguments: [again("condition"), again("then")],
    about:
      "The value behind the first condition that is true. TRUE as the last one catches the rest.",
    example: 'IFS([Price]>100,"high",[Price]>10,"fair",TRUE,"low")',
    give: (call) => {
      const { name, node, args } = call;
      const tests = args.filter((_, index) => index % 2 === 0);
      const values = args.filter((_, index) => index % 2 === 1);
      if (tests.length !== values.length) {
        throw new Wrong(
          "IFS goes in pairs: a condition, then its value.",
          args.at(-1)?.node ?? node,
        );
      }
      for (const test of tests) decides(name, test);
      return {
        kind: oneKind(values, wordsOf(call)),
        ways: values,
        run: (work, page) => {
          for (const [index, test] of tests.entries()) {
            const held = test.run(work, page) as One;
            if (held instanceof Failed) return held;
            if (held === true) return values[index]!.run(work, page);
          }
          return failures.noneTrue;
        },
      };
    },
  },
  {
    name: "SWITCH",
    group: "Logic",
    arguments: [plain("value"), again("is"), again("then")],
    about:
      "Looks a value up in pairs: what it can be, and what to give then. One more at the end is for all the rest.",
    example: 'SWITCH([Status],"Done","🟢","🟡")',
    give: (call) => {
      const { name, args, names } = call;
      const [value, ...others] = args as [Part, ...Part[]];
      const rest = others.length % 2 === 1 ? others.at(-1) : undefined;
      const pairs = Array.from({ length: Math.floor(others.length / 2) }, (_, index) => ({
        is: others[index * 2]!,
        gives: others[index * 2 + 1]!,
      }));
      for (const part of [value, ...pairs.map(({ is }) => is)]) {
        if (part.kind.many === undefined) continue;
        throw new Wrong(
          `${name} looks one value up, and these are ${kindInWords(part.kind)}.`,
          part.node,
        );
      }
      const { of } = value.kind;
      const tests = pairs.map(({ is, gives }) => {
        if (of !== "nothing") wants(`${name} compares with what comes first, so it`, [of], is);
        tieTexts(value, is, names);
        return { is, gives, isSame: comparing("=", of === "nothing" ? is.kind.of : of) };
      });
      const ways = [...pairs.map(({ gives }) => gives), ...(rest ? [rest] : [])];
      return {
        kind: oneKind(ways, wordsOf(call)),
        ways,
        run: (work, page) => {
          const found = value.run(work, page) as One;
          if (found instanceof Failed) return passedOn(found);
          for (const { is, gives, isSame } of tests) {
            const each = is.run(work, page) as One;
            if (each instanceof Failed) return passedOn(each);
            work.spend(typeof each === "string" ? each.length >> 3 : 0);
            if (isSame(found, each)) return gives.run(work, page);
          }
          if (rest) return rest.run(work, page);
          // As everywhere, what is made of an empty value is empty.
          return found === null ? null : failures.notAmong;
        },
      };
    },
  },
  {
    name: "AND",
    group: "Logic",
    arguments: [again("conditions")],
    about: "Whether all the conditions are true.",
    example: 'AND([Due date]<TODAY(),[Status]<>"Done")',
    give: conditions(true),
  },
  {
    name: "OR",
    group: "Logic",
    arguments: [again("conditions")],
    about: "Whether at least one of the conditions is true.",
    example: 'OR([Status]="Done",[Price]=0)',
    give: conditions(false),
  },
  {
    name: "NOT",
    group: "Logic",
    arguments: [plain("condition")],
    about: "Whether a condition isn't true.",
    example: "NOT([Paid])",
    give: single(["checkbox"], "checkbox", ([held]: [boolean | null]) => held !== true, true),
  },
  {
    name: "ISBLANK",
    group: "Logic",
    arguments: [plain("value")],
    about: "Whether there is nothing there.",
    example: "ISBLANK([Due date])",
    give: ({ args: [part] }) => ({
      kind: { of: "checkbox" },
      run: (work, page) => {
        const value = part!.run(work, page);
        if (!Array.isArray(value)) return isUntold(value as One) ? value : value === null;
        work.spend(value.length);
        return value.find(isUntold) ?? value.every((one) => one === null);
      },
    }),
  },
  {
    name: "IFERROR",
    group: "Logic",
    arguments: [plain("value"), plain("instead")],
    about: "A value, or another one when it can't be worked out.",
    example: "IFERROR([Price]/[Amount],0)",
    give: (call) => {
      const [value, instead] = call.args as [Part, Part];
      const ways = [value, instead];
      const kind = oneKind(ways, wordsOf(call));
      if (instead.kind.many !== undefined && value.kind.many !== undefined) {
        throw new Wrong(
          `IFERROR puts one value in for each that can't be worked out, and these are ${kindInWords(instead.kind)}.`,
          instead.node,
        );
      }
      return {
        kind: value.kind.many === undefined ? kind : { ...kind, many: value.kind.many },
        ways,
        run: (work, page): Value => {
          const found = value.run(work, page);
          if (!Array.isArray(found)) return isWrong(found as One) ? instead.run(work, page) : found;
          work.spend(found.length);
          if (!found.some(isWrong)) return found;
          const other = instead.run(work, page) as One;
          return found.map((one) => (isWrong(one) ? other : one));
        },
      };
    },
  },
  {
    name: "TODAY",
    group: "Dates",
    arguments: [],
    about: "The day it is now.",
    example: "[Due date]<TODAY()",
    give: () => ({ kind: { of: "date" }, run: (work) => work.today }),
  },
  {
    name: "DATE",
    group: "Dates",
    arguments: [plain("year"), plain("month"), plain("day")],
    about: "The date with this year, month and day.",
    example: "DATE(2027,12,31)",
    give: single(["number", "number", "number"], "date", (parts: number[]) => {
      const [year, month, day] = parts.map(Math.trunc) as [number, number, number];
      if (year < 0) return failures.noDay;
      // Excel adds 1900 to a year before that, as it has no such dates. Loom's Dates have them,
      // so a year is the one it says, and a short one, which can mean either, is none.
      return year < 1000 ? failures.shortYear : dayInMonth(year, month, day);
    }),
  },
  {
    name: "YEAR",
    group: "Dates",
    arguments: [plain("date")],
    about: "The year of a date.",
    example: "YEAR([Due date])",
    give: datePart("year"),
  },
  {
    name: "MONTH",
    group: "Dates",
    arguments: [plain("date")],
    about: "The month of a date, from 1 to 12.",
    example: "MONTH([Due date])",
    give: datePart("month"),
  },
  {
    name: "DAY",
    group: "Dates",
    arguments: [plain("date")],
    about: "The day of the month of a date.",
    example: "DAY([Due date])",
    give: datePart("day"),
  },
  {
    name: "DAYS",
    group: "Dates",
    arguments: [plain("end"), plain("start")],
    about: "How many days lie between two dates. The later one goes first.",
    example: "DAYS([Due date],TODAY())",
    give: single(["date", "date"], "number", ([end, start]: [number, number]) => end - start),
  },
  {
    name: "EDATE",
    group: "Dates",
    arguments: [plain("date"), plain("months")],
    about: "The same day so many months later, or earlier with a minus.",
    example: "EDATE([Begin],3)",
    give: single(["date", "number"], "date", monthsOn),
  },
  {
    name: "EOMONTH",
    group: "Dates",
    arguments: [plain("date"), plain("months")],
    about: "The last day of the month so many months later. 0 is the date's own month.",
    example: "EOMONTH([Begin],0)",
    give: single(["date", "number"], "date", ([day, months]: [number, number]) => {
      const { year, month } = dayOf(day);
      return dayInMonth(year, month + Math.trunc(months));
    }),
  },
  {
    name: "WEEKDAY",
    group: "Dates",
    arguments: [plain("date"), maybe("way")],
    about: "The day of the week: 1 is Sunday, or Monday when the way is 2.",
    example: "WEEKDAY([Due date],2)",
    give: single(["date", "number"], "number", weekday),
  },
  {
    name: "ISOWEEKNUM",
    group: "Dates",
    arguments: [plain("date")],
    about: "The number of the week in its year, with weeks from Monday on.",
    example: "ISOWEEKNUM([Due date])",
    give: single(["date"], "number", isoWeek),
  },
  {
    name: "LEN",
    group: "Text",
    arguments: [plain("text")],
    about: "How many characters a text has.",
    example: "LEN([Title])",
    give: single(
      ["text"],
      "number",
      ([text]: [string | null]) => (text === null ? 0 : (lettersOf(text) ?? text).length),
      true,
    ),
  },
  {
    name: "LEFT",
    group: "Text",
    arguments: [plain("text"), maybe("characters")],
    about: "The first characters of a text; one if it doesn't say how many.",
    example: "LEFT([Title],3)",
    give: single(["text", "number"], "text", ([text, count = 1]: [string, number?]) =>
      piece(text, count, false),
    ),
  },
  {
    name: "RIGHT",
    group: "Text",
    arguments: [plain("text"), maybe("characters")],
    about: "The last characters of a text; one if it doesn't say how many.",
    example: "RIGHT([Title],3)",
    give: single(["text", "number"], "text", ([text, count = 1]: [string, number?]) =>
      piece(text, count, true),
    ),
  },
  {
    name: "SUBSTITUTE",
    group: "Text",
    arguments: [plain("text"), plain("old"), plain("new"), maybe("which one")],
    about:
      "A text with one piece changed for another, everywhere or only where it comes up again so many times.",
    example: 'SUBSTITUTE([Title],"-"," ")',
    give: single(["text", "text", "text", "number"], "text", substituted, true),
  },
  {
    name: "TEXT",
    group: "Text",
    arguments: [plain("number or date"), plain("pattern")],
    about:
      'Writes a number or a date out as a pattern says, such as "0.00", "dd.mm.yyyy" or "mmmm yyyy". [$-de-DE] in front has the names of months and days in German.',
    example: 'TEXT([Due date],"mmmm yyyy")',
    give: ({ name, args }) => {
      const [value, pattern] = args as [Part, Part];
      wants(name, ["number", "date"], value);
      wants(name, ["text"], pattern);
      const of = value.kind.of === "date" ? "date" : "number";
      if (pattern.node.is === "text") {
        const { trouble } = patternOf(pattern.node.token.text, of);
        if (trouble !== undefined) throw new Wrong(trouble, pattern.node);
      }
      const many = sharedRows([value, pattern]);
      return {
        kind: { of: "text", many },
        run: (work, page) =>
          together(work, [value.run(work, page), pattern.run(work, page)], ([one, by]) => {
            if (one === null || by === null) return null;
            work.spend(8);
            const { write, trouble } = patternOf(by as string, of);
            if (trouble !== undefined) return noPattern(trouble);
            return madeText(write(one as number));
          }),
      };
    },
  },
  {
    name: "TEXTJOIN",
    group: "Text",
    arguments: [plain("between"), plain("skip empty ones"), again("values")],
    about: "Joins values into one text, with something between them. TRUE skips the empty ones.",
    example: 'TEXTJOIN(", ",TRUE,[Tasks].[Title])',
    give: ({ name, args }) => {
      const [between, skips, ...values] = args as [Part, Part, ...Part[]];
      wants(name, ["text"], between);
      wants(name, ["checkbox"], skips);
      for (const part of [between, skips]) {
        if (part.kind.many === undefined) continue;
        throw new Wrong(
          `${name} needs one value here, and these are ${kindInWords(part.kind)}.`,
          part.node,
        );
      }
      for (const part of values) {
        if (part.kind.of !== "pages") continue;
        throw new Wrong(
          `${name} joins ${severalOf("text")}, and ${whatItIs(part)}.${wayTo(["text"], part)}`,
          part.node,
        );
      }
      return {
        kind: { of: "text" },
        run: (work, page) => {
          const by = between.run(work, page) as One;
          const skip = skips.run(work, page) as One;
          if (by instanceof Failed) return by;
          if (skip instanceof Failed) return skip;
          const sign = (by as string | null) ?? "";
          const texts: string[] = [];
          let length = 0;
          for (const { kind, run } of values) {
            const value = run(work, page);
            const list = Array.isArray(value) ? value : [value as One];
            work.spend(list.length);
            for (const one of list) {
              if (one instanceof Failed) return one;
              if (one === null && skip === true) continue;
              const text = asText(one, kind.of);
              length += text.length + (texts.length > 0 ? sign.length : 0);
              if (length > longestText) return failures.tooLong;
              texts.push(text);
            }
          }
          return madeText(texts.join(sign));
        },
      };
    },
  },
];

function counted(args: readonly Part[], counts: (value: One) => boolean): Given {
  const runs = args.map(({ run }) => run);
  return {
    kind: { of: "number" },
    run: (work, page) => {
      let count = 0;
      for (const run of runs) {
        const values = eachPage(listOf(run(work, page)));
        work.spend(values.length);
        for (const value of values) {
          if (isUntold(value)) return value;
          if (value !== null && counts(value)) count += 1;
        }
      }
      return count;
    },
  };
}

const byName = new Map(all.map((each) => [each.name, each]));
export const functionNamed = (name: string) => byName.get(name.toUpperCase());

/** Every function there is, for the suggestions and for Claude. */
export const functions: readonly FunctionHelp[] = all.map(
  ({ name, group, arguments: args, about, example }) => ({
    name,
    group,
    arguments: args,
    about,
    example,
  }),
);

/** How a function is written, as a reminder. */
export function shapeOf({ name, arguments: args }: FunctionHelp): string {
  const last = args.at(-1)?.repeats ? ",…" : "";
  return `${name}(${args.map((each) => each.name).join(", ")}${last})`;
}

export function given(call: Call): Given {
  const called = functionNamed(call.name)!;
  const least = called.arguments.filter(({ optional }) => !optional).length;
  const most = called.arguments.at(-1)?.repeats ? Infinity : called.arguments.length;
  const count = call.args.length;
  if (count < least || count > most) {
    const needs = most === 0 ? `${call.name} needs nothing in its parentheses` : "This is written";
    throw new Wrong(`${needs}: ${shapeOf(called)}.`, call.node);
  }
  return called.give(call);
}
