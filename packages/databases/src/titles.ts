// What a Template's title takes from each new row: "Rent {Due}" or
// `Rent {TEXT([Due],"mmmm yyyy")}`. Between braces stands the name of a Property, or any
// line a Formula can be. What means nothing there stays as it is written, since braces are
// also just letters; `trouble` says so to whoever writes the title.

import type { DatabaseSetup, Property, RowValues, StoredValue } from "@loom/contract";
import { inBrackets, oneCalled, type Formula, type Formulas, type Problem } from "@loom/formula";
import { t } from "@loom/language";
import { typeGiven, type Failure, type Gives } from "./formulas.ts";
import { inLook } from "./numbers.ts";
import { isTitleNamed, propertiesOf } from "./properties.ts";
import { valueInWords } from "./values.ts";

/** One pair of braces in a title. */
export interface Blank {
  /** As it is written, braces and all. */
  written: string;
  /** What is taken, when it is said by the name of a Property alone. */
  property?: (Property & Gives) | undefined;
  /** And when it is a line. */
  formula?: Formula | undefined;
  /** Why it stays as it is written, in a sentence. */
  trouble?: string | undefined;
  /** And what is wrong with the line, when that is why. */
  problem?: Problem | undefined;
}

/** The Database of a Template: its setup with what each Formula gives (`withGives`). */
export interface TitleHome {
  id: string;
  setup: Pick<DatabaseSetup, "properties" | "titleName">;
  formulas: Formulas;
}

/** A brace in a line's own quotes ends nothing. */
const braces = /\{((?:"[^"]*"|[^{}"])*)\}/g;

/** The parts of a title: words, and what each new row fills in. */
export function titleParts(title: string, home: TitleHome): (string | Blank)[] {
  const parts: (string | Blank)[] = [];
  let from = 0;
  for (const found of title.matchAll(braces)) {
    const blank = blankOf(found[0], found[1]!.trim(), home);
    if (!blank) continue;
    if (found.index > from) parts.push(title.slice(from, found.index));
    parts.push(blank);
    from = found.index + found[0].length;
  }
  if (from < title.length) parts.push(title.slice(from));
  return parts;
}

/** The blanks of a title alone. */
export const blanksIn = (title: string, home: TitleHome): Blank[] =>
  title.includes("{") ? titleParts(title, home).filter((part) => typeof part !== "string") : [];

/** Whether a new row's title is another than its Template's. */
export const fillsIn = ({ trouble }: Blank): boolean => trouble === undefined;

/** Undefined for what is no blank at all: nothing, or what is the same for every row. */
function blankOf(written: string, words: string, home: TitleHome): Blank | undefined {
  if (words === "") return undefined;
  const { setup, formulas, id } = home;
  const called = oneCalled(propertiesOf(setup), words);
  if (called?.type === "button")
    return { written, trouble: t("databases.trouble.buttonHoldsNothing") };
  if (called) return { written, property: called };
  if (isTitleNamed(words, setup)) {
    return { written, trouble: t("databases.trouble.titleTakesItself") };
  }
  const { formula, problem } = formulas.read(words, { database: id });
  if (formula) return readsNothing(formula) ? undefined : { written, formula };
  if (isName.test(words))
    return { written, trouble: t("databases.trouble.noPropertyCalled", { name: words }) };
  return { written, trouble: problem.message, problem };
}
/** What nobody would write for a line. */
const isName = /^[\p{L}\p{N}\p{Extended_Pictographic}][^[\]()"&*=<>]*$/u;
const readsNothing = ({ readsInAll: { properties, databases, links, titles, today } }: Formula) =>
  !titles && !today && [properties, databases, links].every(({ length }) => length === 0);

/** What a title takes from a row. */
export interface TitleSource {
  /** What the row holds, with what its Formulas give. */
  values: RowValues;
  give: (formula: Formula) => { value: StoredValue | null } | Failure;
  titleOf: (pageId: string) => string;
}

/** The title of a new row. A blank without a value leaves nothing, not even its space. */
export function filledTitle(
  parts: readonly (string | Blank)[],
  { values, give, titleOf }: TitleSource,
): string {
  const words = parts.map((part) => {
    if (typeof part === "string") return part;
    const { written, property, formula } = part;
    if (property) return inTitle(property, values[property.id] ?? null, titleOf);
    if (!formula) return written;
    const given = give(formula);
    if (!("value" in given)) return "";
    return inTitle({ type: "formula", gives: typeGiven(formula) }, given.value, titleOf);
  });
  return words.join("").replaceAll(/\s+/g, " ").trim();
}

/** A number without a look has no commas here: it is as often a year or a number of its own. */
const inTitle = (
  property: Parameters<typeof valueInWords>[0],
  value: StoredValue | null,
  titleOf: (pageId: string) => string,
): string =>
  typeof value === "number" &&
  property.type !== "id" &&
  property.look === undefined &&
  property.decimals === undefined
    ? inLook(value, undefined, { useGrouping: false, maximumSignificantDigits: 15 })
    : valueInWords(property, value, { titleOf });

/** The same title once a Property or a Database that it names is called something else. */
export function titleRetold(title: string, before: TitleHome, now: TitleHome): string {
  return titleParts(title, before)
    .map((part) => {
      if (typeof part === "string") return part;
      const { written, property, formula } = part;
      if (property) {
        const to = now.setup.properties.find(({ id }) => id === property.id)?.name ?? property.name;
        return to === property.name ? written : `{${to}}`;
      }
      if (!formula) return written;
      const { line } = now.formulas.open(formula.stored, { database: now.id });
      return line === formula.line ? written : `{${line}}`;
    })
    .join("");
}

/** How a Property is written in a title; a Date's month too, which a Template that repeats goes by. */
export const blankFor = ({ name }: Pick<Property, "name">): string => `{${name}}`;
export const monthBlankFor = ({ name }: Pick<Property, "name">): string =>
  `{TEXT(${inBrackets(name)},"mmmm yyyy")}`;
