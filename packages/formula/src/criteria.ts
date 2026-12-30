// What COUNTIF and SUMIF look for: a value, or in quotes a sign and a value, as
// Excel has it: "Done", ">5", "<>", "Ap*", "<"&TODAY().

import { t } from "@loom/language";
import type { Names } from "./names.ts";
import { kindInWords, severalOf, whatItIs, wants, wayTo, type Part } from "./parts.ts";
import { signIn, tieTexts, tieWanted, valueName, withoutWildcards } from "./tied.ts";
import type { TextToken } from "./tree.ts";
import {
  comparing,
  dayFrom,
  Failed,
  folded,
  passedOn,
  type Comparison,
  type KindName,
  type One,
} from "./values.ts";
import type { Work } from "./work.ts";
import { Wrong, withHint } from "./wrong.ts";

export type Test = (value: Exclude<One, Failed>) => boolean;
/** The test for one Page; what it is compared with can be worked out from it. */
export type Criterion = (work: Work, page: string) => Test | Failed;

/** Excel's own limit for one that is matched by * and ?. */
const longestPattern = 255;

export function criterion(who: string, list: Part, wanted: Part, names: Names): Criterion {
  const { of } = list.kind;
  if (of === "nothing") return () => () => false;
  if (wanted.node.is === "text") return written(who, of, list, wanted, names);
  const joined = joinedTo(wanted);
  const [sign, value] = joined ?? ["=" as const, wanted];
  if (value.kind.many !== undefined) {
    throw new Wrong(
      t("formula.wrong.looksForOne", { who, kinds: kindInWords(value.kind) }),
      value.node,
    );
  }
  wants(t("formula.looksThrough", { who, kinds: severalOf(of) }), [of], value);
  if (sign === "=" || sign === "<>") tieTexts(list, value, names);
  return (work, page) => {
    const other = value.run(work, page) as One;
    return other instanceof Failed ? passedOn(other) : testing(work, sign, of, other);
  };
}

/** Compares values with one, which is gone through once and not again for each of them. */
function testing(work: Work, sign: Comparison, of: KindName, other: Exclude<One, Failed>): Test {
  if (of !== "text" || typeof other !== "string") {
    const compare = comparing(sign, of);
    return (one) => compare(one, other);
  }
  const wanted = folded(other);
  work.spend(other.length >> 3);
  const compare = comparing(sign, of, (one) => {
    // Folding never makes a text this much shorter, so a long one needn't be read.
    if (typeof one !== "string" || one.length > wanted.length * 8) return false;
    work.spend(one.length >> 3);
    return one === other || folded(one) === wanted;
  });
  if (sign === "=" || sign === "<>") return (one) => compare(one, other);
  return (one) => {
    // Which goes first is known where they begin to differ.
    if (typeof one === "string") {
      work.spend((Math.min(one.length, other.length) >> 3) + (one.length >> 5));
    }
    return compare(one, other);
  };
}

/** "<"&TODAY(): a sign in quotes, then the one value it is about. */
function joinedTo(wanted: Part): [Comparison, Part] | undefined {
  if (!wanted.parts || wanted.node.is !== "chain" || wanted.node.rest[0]!.sign !== "&")
    return undefined;
  const [first, value, more] = wanted.parts;
  if (first?.node.is !== "text" || !value || more) return undefined;
  const { sign, rest } = signIn(first.node.token.text);
  return sign && rest === "" ? [sign, value] : undefined;
}

function written(who: string, of: KindName, list: Part, wanted: Part, names: Names): Criterion {
  const { token } = wanted.node as { token: TextToken };
  tieWanted(who, token, list, names);
  const { sign = "=", rest } = signIn(token.text);
  const against =
    (value: Exclude<One, Failed>): Criterion =>
    (work) =>
      testing(work, sign, of, value);
  if (token.value) return against(valueName(token, names));
  if (rest === "") {
    if (sign !== "=" && sign !== "<>")
      throw new Wrong(t("formula.wrong.noValueAfter", { sign }), wanted.node);
    return against(null);
  }
  switch (of) {
    case "text": {
      const plain = sign === "=" || sign === "<>" ? withoutWildcards(rest) : rest;
      if (plain !== undefined) return against(plain);
      if (rest.length > longestPattern) {
        throw new Wrong(t("formula.wrong.longSearch", { most: longestPattern }), wanted.node);
      }
      const pattern = patternOf(rest);
      return (work) => (one) => {
        const held = typeof one === "string" && matches(folded(one), pattern, work);
        return held === (sign === "=");
      };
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
  const hint = of === "date" ? t("formula.hints.quotedDate") : wayTo(["text"], list);
  throw new Wrong(
    withHint(t("formula.wrong.looksForText", { what: whatItIs(list) }), hint),
    wanted.node,
  );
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
  // To get here it was read once.
  let steps = text.length;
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
