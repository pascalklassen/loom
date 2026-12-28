// What COUNTIF and SUMIF look for: a value, or in quotes a sign and a value, as
// Excel has it: "Done", ">5", "<>", "Ap*", "<"&TODAY().

import type { Names } from "./names.ts";
import { kindInWords, severalOf, whatItIs, wants, wayTo, type Part } from "./parts.ts";
import type { TextToken } from "./tree.ts";
import {
  comparing,
  dayFrom,
  Failed,
  folded,
  type Comparison,
  type KindName,
  type One,
} from "./values.ts";
import type { Work } from "./work.ts";
import { Wrong } from "./wrong.ts";

export type Test = (value: Exclude<One, Failed>) => boolean;
/** The test for one Page; what it is compared with can be worked out from it. */
export type Criterion = (work: Work, page: string) => Test | Failed;

/** Excel's own limit for one that is matched by * and ?. */
const longestPattern = 255;

export function criterion(who: string, list: Part, wanted: Part, names: Names): Criterion {
  const { of } = list.kind;
  if (of === "nothing") return () => () => false;
  if (wanted.node.is === "text") return written(of, list, wanted, names);
  const joined = joinedTo(wanted);
  const [sign, value] = joined ?? ["=" as const, wanted];
  if (value.kind.many !== undefined) {
    throw new Wrong(
      `${who} looks for one value, and these are ${kindInWords(value.kind)}.`,
      value.node,
    );
  }
  wants(`${who} looks through ${severalOf(of)}, so it`, [of], value);
  const compare = comparing(sign, of);
  return (work, page) => {
    const other = value.run(work, page) as One;
    return other instanceof Failed ? other : (one) => compare(one, other);
  };
}

const always =
  (test: Test): Criterion =>
  () =>
    test;

/** "<"&TODAY(): a sign in quotes, then the one value it is about. */
function joinedTo(wanted: Part): [Comparison, Part] | undefined {
  if (!wanted.parts || wanted.node.is !== "chain" || wanted.node.rest[0]!.sign !== "&")
    return undefined;
  const [first, value, more] = wanted.parts;
  if (first?.node.is !== "text" || !value || more) return undefined;
  const { sign, rest } = signIn(first.node.token.text);
  return sign && rest === "" ? [sign, value] : undefined;
}

const comparisons: readonly Comparison[] = ["<>", "<=", ">=", "<", ">", "="];
function signIn(text: string): { sign: Comparison | undefined; rest: string } {
  const sign = comparisons.find((each) => text.startsWith(each));
  return { sign, rest: sign ? text.slice(sign.length) : text };
}

function written(of: KindName, list: Part, wanted: Part, names: Names): Criterion {
  const { token } = wanted.node as { token: TextToken };
  const property = list.kind.values;
  bindValue(token, property, names, true);
  if (token.value) {
    const compare = comparing((token.value.before || "=") as Comparison, "text");
    const name = valueName(token, names);
    return always((one) => compare(one, name));
  }
  const { sign = "=", rest } = signIn(token.text);
  const compare = comparing(sign, of);
  const against = (value: Exclude<One, Failed>) => always((one) => compare(one, value));
  if (rest === "") {
    if (sign !== "=" && sign !== "<>") throw new Wrong(`After ${sign} comes a value.`, wanted.node);
    return against(null);
  }
  switch (of) {
    case "text": {
      if ((sign === "=" || sign === "<>") && /[*?]/.test(rest)) {
        if (rest.length > longestPattern) {
          throw new Wrong(
            `With * or ? it can have up to ${longestPattern} characters.`,
            wanted.node,
          );
        }
        const pattern = patternOf(rest);
        return (work) => (one) => {
          const held = typeof one === "string" && matches(folded(one), pattern, work);
          return held === (sign === "=");
        };
      }
      return against(rest);
    }
    case "number": {
      const number = Number(rest);
      if (rest.trim() !== "" && Number.isFinite(number)) return against(number);
      break;
    }
    case "date": {
      const day = dayFrom(rest);
      if (day !== null) return against(day);
      break;
    }
    case "checkbox":
      if (/^(true|false)$/i.test(rest)) return against(rest.length === 4);
      break;
    default:
  }
  const hint = of === "date" ? ' A date in quotes is written "2026-12-31".' : wayTo(["text"], list);
  throw new Wrong(`This looks for text, and ${whatItIs(list)}.${hint}`, wanted.node);
}

/**
 * Ties a text to the Choice's, Status's or Tags' value it names, so that it
 * follows when that is renamed. `loosely` lets by what isn't the name of one but
 * can still be looked for.
 */
export function bindValue(
  token: TextToken,
  property: string | undefined,
  names: Names,
  loosely = false,
) {
  if (token.value || property === undefined || token.text === "") return;
  const values = names.property(property)?.property.values ?? [];
  const named = (text: string) =>
    values.find(({ name }) => name === text) ??
    values.find(({ name }) => folded(name.trim()) === folded(text.trim()));
  const whole = named(token.text);
  if (whole) {
    token.value = { property, value: whole.id, before: "" };
    return;
  }
  const { sign, rest } = signIn(token.text);
  if (loosely && (sign === "=" || sign === "<>")) {
    const found = named(rest);
    if (found) {
      token.value = { property, value: found.id, before: sign };
      return;
    }
  }
  if (loosely && (rest === "" || /[*?]/.test(rest))) return;
  const all = values.map(({ name }) => name).join(", ");
  throw new Wrong(
    all ? `“${rest}” isn't one of its values: ${all}.` : "It has no values to choose from yet.",
    token,
  );
}

/** What the value a text is tied to is called now. */
export function valueName(token: TextToken, names: Names): string {
  const { property, value } = token.value!;
  const found = names.property(property);
  const named = found?.property.values?.find(({ id }) => id === value);
  if (named) return named.name;
  if (!found) throw new Wrong("This was a value of a Property that was deleted for good.", token);
  const now = found.property.values ? "and it was deleted" : "which has none now";
  throw new Wrong(`This was a value of ${found.property.name}, ${now}.`, token);
}

// "*" is any letters and "?" is one; a "~" before either means the sign itself.
type Pattern = readonly { letter: string; any: "" | "one" | "many" }[];
function patternOf(text: string): Pattern {
  const pattern: { letter: string; any: "" | "one" | "many" }[] = [];
  const letters = folded(text);
  for (let at = 0; at < letters.length; at += 1) {
    const letter = letters[at]!;
    const next = letters[at + 1] ?? "";
    if (letter === "~" && (next === "*" || next === "?" || next === "~")) {
      at += 1;
      pattern.push({ letter: next, any: "" });
    } else pattern.push({ letter, any: letter === "*" ? "many" : letter === "?" ? "one" : "" });
  }
  return pattern;
}

/** Goes back to the last * only, so it takes no longer than text times pattern. */
function matches(text: string, pattern: Pattern, work: Work): boolean {
  let [at, part, star, from] = [0, 0, -1, 0];
  let steps = 0;
  while (at < text.length) {
    steps += 1;
    const wanted = pattern[part];
    if (wanted?.any === "many") {
      [star, from] = [part, at];
      part += 1;
    } else if (wanted && (wanted.any === "one" || wanted.letter === text[at])) {
      at += 1;
      part += 1;
    } else if (star >= 0) {
      from += 1;
      [at, part] = [from, star + 1];
    } else break;
  }
  work.spend(steps >> 3);
  while (pattern[part]?.any === "many") part += 1;
  return at === text.length && part === pattern.length;
}
