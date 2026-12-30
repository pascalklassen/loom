// What can stand at the caret of a line that isn't finished.

import { t } from "@loom/language";
import { functionNamed, functions, type FunctionHelp } from "./functions.ts";
import { firstNames, type Named, type Names } from "./names.ts";
import type { PartKind } from "./parts.ts";
import { typeName, type FormulaPlace } from "./setup.ts";
import { asWanted } from "./tied.ts";
import { inBrackets, inQuotes, nameAt, tokensOf, wordEnd, type Token } from "./tokens.ts";
import { isAll } from "./tree.ts";
import { folded } from "./values.ts";

export interface Suggestion {
  is: "name" | "function" | "value";
  name: string;
  /** What it is, in a few words: "Date", "Pages, linked by Spec", or what a function gives. */
  about: string;
  /** Taking it puts `text` in place of the letters from `from` to `to`, */
  text: string;
  from: number;
  to: number;
  /** and the caret so many letters into `text`. */
  caret: number;
}

export interface Suggestions {
  /** Likely ones first; empty where a sign has to come before anything else. */
  items: readonly Suggestion[];
  /** The function the caret is inside of, and which of its `arguments` it is at. */
  call?: { of: FunctionHelp; argument: number } | undefined;
}

interface Around {
  names: Names;
  /** What some words out of the line give, if they work by themselves. */
  kindOf: (words: string) => PartKind | undefined;
  /** Whether this line can read that Formula. */
  works: (property: string) => boolean;
}
type Typed = { from: number; to: number };

export function completions(
  line: string,
  caret: number,
  place: FormulaPlace,
  around: Around,
): Suggestions {
  const tokens = tokensOf(line.slice(0, caret));
  const last = tokens.at(-1);
  const calls = callsAround(tokens);
  const call = helpFor(calls.at(-1));
  const found = (items: readonly Suggestion[]): Suggestions => ({ items, call });

  // In ALL( ) stands a Database's name.
  const isOpened = (token: Token | undefined, at: number) =>
    isSign(token, "(") && isAll(tokens[tokens.length + at - 1]);
  if (last?.is === "odd") {
    if (!last.open) return found([]);
    const { is, written } = last.open;
    const end = is === "name" ? endOfName(line, last.from) : endOfText(line, caret);
    const typed = { from: last.from, to: end ?? caret };
    if (is === "name" && isOpened(tokens.at(-2), -2)) return found(databasesFor(typed, written));
    return found(
      is === "name"
        ? namesFor(tokens, typed, written)
        : valuesFor(tokens.slice(0, -1), typed, written),
    );
  }
  const here = { from: caret, to: caret };
  if (isSign(last, ".")) return found(namesFor([...tokens, last!], here, ""));
  if (last?.is === "word" && last.to === caret) {
    const typed = { from: last.from, to: wordEnd(line, caret) };
    if (isOpened(tokens.at(-2), -2)) return found(databasesFor(typed, last.word));
    if (isSign(tokens.at(-2), ".")) return found(namesFor(tokens, typed, last.word));
    return found([...functionsFor(typed, last.word), ...namesFor([last], typed, last.word)]);
  }
  // After a value comes a sign, and only then the next one.
  if (last && (last.is !== "sign" || last.sign === ")" || last.sign === "%")) return found([]);
  if (isOpened(last, -1)) return found(databasesFor(here, ""));
  return found([
    ...valuesFor(tokens, here, ""),
    ...namesFor([], here, ""),
    ...functionsFor(here, ""),
  ]);

  /** The names of the Database that the links right before the last word lead to. */
  function namesFor(before: readonly Token[], { from, to }: Typed, asked: string): Suggestion[] {
    const start = pathStart(before, before.length - 1);
    const path = before.slice(start, -2);
    let database: string | undefined = place.database;
    if (path.length > 0) {
      const kind = around.kindOf(line.slice(path[0]!.from, path.at(-1)!.to));
      if (kind?.of !== "pages") return [];
      database = kind.database;
    }
    const all: readonly Named[] =
      database === undefined
        ? [{ name: t("databases.title"), meaning: { is: "title" } }]
        : around.names.in(database).names;
    const usable = all.filter(
      ({ property, meaning }) =>
        meaning.is !== "property" ||
        (property?.type !== "button" &&
          (property?.type !== "formula" || around.works(property.id))),
    );
    const title = usable.filter(({ meaning }) => meaning.is === "title");
    const rest = usable.filter(({ meaning }) => meaning.is !== "title");
    // Those that aren't linked here, once one is asked for.
    const others =
      path.length > 0 || asked.trim() === ""
        ? []
        : databases()
            .filter(({ name }) => folded(name).startsWith(folded(asked.trim())))
            .map(({ name }): Suggestion => {
              const text = `ALL(${inBrackets(name)})`;
              const about = t("formula.suggested.everyRow");
              return { is: "name", name: text, about, text, from, to, caret: text.length };
            });
    const own = fitting([...title, ...rest], asked).map(({ name, meaning, property }) => {
      const text = inBrackets(name);
      const about =
        meaning.is === "title"
          ? typeName("text")
          : meaning.is === "linked"
            ? t("formula.suggested.linkedBy", { property: property!.name })
            : typeName(property!.type);
      return { is: "name" as const, name, about, text, from, to, caret: text.length };
    });
    return [...own, ...others];
  }

  function databases() {
    return [...around.names.databasesFrom(place.database).names].map(([name, database]) => ({
      name,
      about: firstNames(database),
    }));
  }
  function databasesFor({ from, to }: Typed, asked: string): Suggestion[] {
    // Its closing bracket may be there already.
    const close = line[to] === ")" ? 1 : 0;
    return fitting(databases(), asked).map(({ name, about }) => {
      const text = `${inBrackets(name)})`;
      return { is: "name", name, about, text, from, to: to + close, caret: text.length };
    });
  }

  /** The values of what the caret's one is compared with. */
  function valuesFor(before: readonly Token[], { from, to }: Typed, asked: string): Suggestion[] {
    const ahead = before.at(-1);
    const compared = calls.at(-1);
    let words: Typed | undefined;
    // What COUNTIF looks for can have a sign in front, so a name is written so that it has none.
    let written = "";
    if (isSign(ahead, "=") || isSign(ahead, "<>")) words = lastValue(before.slice(0, -1));
    else if (isSign(ahead, ",") && /^(COUNTIF|SUMIF)$/i.test(compared?.name ?? "")) {
      const { from: first, commas } = compared!;
      if (commas.length === 1) {
        words = { from: first, to: commas[0]! };
        written = "=";
      }
    } else if (isSign(ahead, ",") && /^SWITCH$/i.test(compared?.name ?? "")) {
      const { from: first, commas } = compared!;
      // What it can be, and what to give then, take turns.
      if (commas.length % 2 === 1) words = { from: first, to: commas[0]! };
    }
    const values = words && around.kindOf(line.slice(words.from, words.to))?.values;
    if (values === undefined || around.names.unseen(values) !== undefined) return [];
    const about = t("formula.suggested.valueOf", {
      property: around.names.property(values)!.property.name,
    });
    return fitting(around.names.valuesOf(values), asked).map(({ name }) => {
      const text = inQuotes(asWanted(name, written));
      return { is: "value", name, about, text, from, to, caret: text.length };
    });
  }

  function functionsFor({ from, to }: Typed, asked: string): Suggestion[] {
    // Its brackets may be there already.
    const open = line[to] === "(";
    return functions
      .filter(({ name }) => name.startsWith(asked.toUpperCase()))
      .map(({ name, about, arguments: args }) => {
        const text = open ? name : `${name}()`;
        const inside = name.length + 1;
        const after = args.length === 0 && !open ? text.length : inside;
        return {
          is: "function",
          name,
          about: about(),
          text: open ? `${name}(` : text,
          from,
          to: open ? to + 1 : to,
          caret: after,
        };
      });
  }
}

const isSign = (token: Token | undefined, sign: string) =>
  token?.is === "sign" && token.sign === sign;

/** Those that begin with what was typed, then those that have it further in. */
function fitting<Item extends { name: string }>(items: readonly Item[], asked: string): Item[] {
  const wanted = folded(asked.trim());
  const begins = items.filter(({ name }) => folded(name).startsWith(wanted));
  const has = items.filter(({ name }) => folded(name).indexOf(wanted) > 0);
  return [...begins, ...has.filter((item) => !begins.includes(item))];
}

/** Where a name ends that the caret is in, when it has an end of its own. */
function endOfName(line: string, from: number): number | undefined {
  const name = nameAt(line, from);
  return name.is === "name" ? name.to : undefined;
}

/** The same for a text, but not across what is likely no part of it. */
function endOfText(line: string, caret: number): number | undefined {
  for (let at = caret; at < line.length; at += 1) {
    if (line[at] === "[" || line[at] === ",") return undefined;
    if (line[at] !== '"') continue;
    if (line[at + 1] !== '"') return at + 1;
    at += 1;
  }
  return undefined;
}

interface OpenCall {
  /** Undefined for brackets of their own. */
  name: string | undefined;
  /** Where its first value begins, and where its commas are. */
  from: number;
  commas: number[];
}
function callsAround(tokens: readonly Token[]): OpenCall[] {
  const open: OpenCall[] = [];
  for (const [index, token] of tokens.entries()) {
    if (token.is !== "sign") continue;
    const before = tokens[index - 1];
    if (token.sign === "(") {
      open.push({
        name: before?.is === "word" ? before.word : undefined,
        from: token.to,
        commas: [],
      });
    } else if (token.sign === ")") open.pop();
    else if (token.sign === ",") open.at(-1)?.commas.push(token.from);
  }
  return open;
}

function helpFor(call: OpenCall | undefined): Suggestions["call"] {
  const named = functionNamed(call?.name ?? "");
  if (!call || !named) return undefined;
  const of = functions.find(({ name }) => name === named.name)!;
  const { arguments: args } = of;
  const count = call.commas.length;
  if (count < args.length) return { of, argument: count };
  const again = args.filter(({ repeats }) => repeats).length;
  if (again === 0) return { of, argument: Math.max(0, args.length - 1) };
  const first = args.length - again;
  return { of, argument: first + ((count - first) % again) };
}

/** Where a name with those before its dots begins, which can be ALL([Tasks]). */
function pathStart(tokens: readonly Token[], at: number): number {
  let start = at;
  while (isSign(tokens[start - 1], ".") && tokens[start - 2]) {
    start -= 2;
    if (isSign(tokens[start], ")") && isAll(tokens[start - 3])) return start - 3;
  }
  return start;
}

/** The last whole value of some words: a name with its dots, or a function with its brackets. */
function lastValue(tokens: readonly Token[]): Typed | undefined {
  const last = tokens.at(-1);
  if (!last) return undefined;
  let start = tokens.length - 1;
  if (isSign(last, ")")) {
    let depth = 0;
    for (; start >= 0; start -= 1) {
      if (isSign(tokens[start], ")")) depth += 1;
      else if (isSign(tokens[start], "(")) depth -= 1;
      if (depth === 0) break;
    }
    if (tokens[start - 1]?.is === "word") start -= 1;
  } else start = pathStart(tokens, start);
  const first = tokens[Math.max(0, start)]!;
  return { from: first.from, to: last.to };
}
