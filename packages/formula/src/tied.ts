// Ties texts to the Choice's, Status's or Tags' values they name, so that they
// follow when one is renamed, and says so when a text names none.

import type { Names } from "./names.ts";
import type { Part } from "./parts.ts";
import type { TextToken } from "./tree.ts";
import { folded, type Comparison } from "./values.ts";
import { Wrong } from "./wrong.ts";

// ---------------------------------------------------------------- what is looked for

// COUNTIF and SUMIF read a text as Excel does: a sign in front, * for any letters,
// ? for one, and a ~ before what is meant as it is.

const comparisons: readonly Comparison[] = ["<>", "<=", ">=", "<", ">", "="];
export function signIn(text: string): { sign: Comparison | undefined; rest: string } {
  const sign = comparisons.find((each) => text.startsWith(each));
  return { sign, rest: sign ? text.slice(sign.length) : text };
}

/** The text meant, without the ~ in it; none where it can be one of several. */
export function withoutWildcards(text: string): string | undefined {
  const plain = text.replaceAll(/~([*?~])/g, "$1");
  return /[*?]/.test(text.replaceAll(/~[*?~]/g, "")) ? undefined : plain;
}

/** A value's name with `before` in front, as it has to be written to mean just that one. */
export function asWanted(name: string, before: string): string {
  if (before === "") return name;
  const written = name.replaceAll(/[*?]|~(?=[*?~])/g, "~$&");
  // "=Done" is "Done", but "=<5" isn't "<5".
  return before === "=" && !signIn(name).sign ? written : before + written;
}

// ---------------------------------------------------------------- tying

function tie(token: TextToken, property: string, name: string, before: string, names: Names) {
  const values = names.valuesOf(property);
  const found =
    values.find((value) => value.name === name) ??
    values.find((value) => folded(value.name.trim()) === folded(name.trim()));
  if (!found) return false;
  token.value = { property, value: found.id, before };
  token.text = asWanted(found.name, before);
  return true;
}

function noValue(token: TextToken, property: string, name: string, names: Names): Wrong {
  const all = names
    .valuesOf(property)
    .map((value) => value.name)
    .join(", ");
  return new Wrong(
    all ? `“${name}” isn't one of its values: ${all}.` : "It has no values to choose from yet.",
    token,
  );
}

/** What a part can give, whichever way through it is taken. */
interface Ends {
  /** Texts that stand in the line. */
  texts: readonly TextToken[];
  /** The Property whose values all the rest are. */
  values: string | undefined;
  /** Whether there is something else among them. */
  mixed: boolean;
}
export function endsOf(part: Part): Ends {
  const texts: TextToken[] = [];
  const values = new Set<string | undefined>();
  const waiting = [part];
  for (const { node, ways, kind } of waiting) {
    if (ways) waiting.push(...ways);
    else if (node.is === "text") {
      if (node.token.text !== "") texts.push(node.token);
    } else if (kind.of !== "nothing") values.add(kind.values);
  }
  const [first] = values;
  const mixed = values.size > 1 || (values.size === 1 && first === undefined);
  return { texts, values: mixed ? undefined : first, mixed };
}

/**
 * Ties the texts on both sides of a comparison to the values on the other. One
 * that is no value is refused, unless it is a text that the other side can give.
 */
export function tieTexts(one: Part, other: Part, names: Names) {
  const [left, right] = [endsOf(one), endsOf(other)];
  for (const [here, there] of [
    [left, right],
    [right, left],
  ] as const) {
    if (there.values === undefined) continue;
    const unseen = names.unseen(there.values);
    for (const token of here.texts) {
      // Whether it is one of its values would be told by either answer.
      if (unseen !== undefined && !token.value && !givesText(there, token.text)) {
        throw new Wrong(unseen, token);
      }
      if (token.value || tie(token, there.values, token.text, "", names)) continue;
      if (!givesText(there, token.text)) throw noValue(token, there.values, token.text, names);
    }
  }
  tieAlong(left, right, names);
  tieAlong(right, left, names);
}

const givesText = ({ texts }: Ends, text: string) =>
  texts.some((each) => folded(each.text) === folded(text));

/** In IF([Paid],[Status],"Done")="Done" the first "Done" is a value because the second is. */
function tieAlong(here: Ends, there: Ends, names: Names) {
  const property = there.texts.find(({ value }) => value)?.value?.property;
  if (property === undefined || there.mixed) return;
  for (const token of here.texts) {
    if (!token.value) tie(token, property, token.text, "", names);
  }
}

/** The same for a text that COUNTIF or SUMIF looks for, which can have a sign in front. */
export function tieWanted(who: string, token: TextToken, list: Part, names: Names) {
  const ends = endsOf(list);
  const { values } = ends;
  if (values === undefined) return;
  if (!token.value) {
    const { sign = "=", rest } = signIn(token.text);
    const ordered = sign !== "=" && sign !== "<>";
    const unseen = names.unseen(values);
    if (unseen !== undefined && rest !== "") throw new Wrong(unseen, token);
    const name = withoutWildcards(rest);
    // "", "<>" and what has a * are about more than one value.
    if (!ordered && (rest === "" || name === undefined)) return;
    const whole = withoutWildcards(token.text);
    const tied =
      (!ordered && tie(token, values, name!, sign, names)) ||
      // Where a sign makes no sense it can only be part of a name.
      (whole !== undefined && tie(token, values, whole, "=", names));
    if (!tied) {
      if (ordered && rest !== "") {
        const called = names.nameOf({ is: "property", property: values }, undefined);
        throw new Wrong(
          `${who} looks for values of ${called} with = or <> only, not with ${sign}.`,
          token,
        );
      }
      if (ordered || givesText(ends, name!)) return;
      throw noValue(token, values, name!, names);
    }
  }
  const wanted: Ends = { texts: [token], values: undefined, mixed: false };
  tieAlong(ends, wanted, names);
}

/** What the value a text is tied to is called now. */
export function valueName(token: TextToken, names: Names): string {
  const { property, value } = token.value!;
  const named = names.valuesOf(property).find(({ id }) => id === value);
  if (named) return named.name;
  const found = names.property(property);
  if (!found) {
    const message = "It names a value of a Property that was deleted for good.";
    throw new Wrong(message, token, { gone: true });
  }
  const { name, values } = found.property;
  if (!values) throw new Wrong(`It names a value of ${name}, which has none now.`, token);
  throw new Wrong(`It names a value of ${name} that was deleted.`, token, { gone: true });
}
