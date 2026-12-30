// The parts of a formula once they are checked: what kind each gives, and how
// it is worked out; with what the signs and the functions ask of them.

import type { Node } from "./tree.ts";
import { inBrackets } from "./tokens.ts";
import type { KindName, Value } from "./values.ts";
import type { Run, Work } from "./work.ts";
import { Wrong } from "./wrong.ts";

export interface PartKind {
  /** "nothing" is what "" gives: it is empty, and fits with every kind. */
  of: KindName | "nothing";
  /**
   * Set when there can be several values: which rows they belong to. Two lists
   * can be put together one by one only when this is the same.
   */
  many?: string | undefined;
  /** For Pages: the one Database they are all in. */
  database?: string | undefined;
  /** For Text that is a Choice's, a Status's or Tags' value: the Property. */
  values?: string | undefined;
}

export interface Part {
  kind: PartKind;
  run: Run;
  node: Node;
  /** How many parts stand inside one another here, those of the Formulas it reads included. */
  height: number;
  /** Set where it is the same for every Page, and so worked out once for all of them. */
  fixed?: true | undefined;
  /** For signs in a row, what stands between them. */
  parts?: readonly Part[] | undefined;
  /** For one that decides, such as IF: those of which it gives one. */
  ways?: readonly Part[] | undefined;
  /** For the Tags of several Pages: the Tags of each, and whose Pages those are. */
  tags?: { many: string; of: (work: Work, page: string) => Value | readonly Value[] } | undefined;
  /**
   * For an answer about each tag of several Pages: the one about each Page, which is what
   * picks Pages.
   */
  perPage?: Pick<Part, "kind" | "run"> | undefined;
}

const words: Record<PartKind["of"], [one: string, several: string]> = {
  number: ["a number", "numbers"],
  text: ["text", "texts"],
  date: ["a date", "dates"],
  checkbox: ["yes or no", "answers of yes or no"],
  pages: ["a Page", "Pages"],
  nothing: ["nothing", "empty values"],
};
export const oneOf = (kind: KindName) => words[kind][0];
export const severalOf = (kind: KindName) => words[kind][1];
export const kindInWords = ({ of, many }: PartKind) =>
  many === undefined ? words[of][0] : `several ${words[of][1]}`;

/** The name a part goes by in a sentence. */
function called(part: Part): string {
  return (part.node.is === "name" && part.node.steps.at(-1)?.name) || "this";
}
/** "Price is text", "Hours holds several numbers". */
export const whatItIs = (part: Part) => {
  const name = called(part);
  const verb = part.kind.many !== undefined && name !== "this" ? "holds" : "is";
  return `${name} ${verb} ${kindInWords(part.kind)}`;
};

/** How to get what was asked for from what is there, where that is easily said. */
export function wayTo(wanted: readonly PartKind["of"][], part: Part): string {
  const { node, kind } = part;
  if (kind.of === "pages" && wanted.includes("text") && node.is === "name") {
    const steps = node.steps.map(({ name }) => inBrackets(name));
    const names = [...(node.all ? [`ALL(${inBrackets(node.all.name)})`] : []), ...steps].join(".");
    return ` ${kind.many === undefined ? "Its title is" : "Their titles are"} ${names}.[Title].`;
  }
  if (wanted.includes("date") && node.is === "text") {
    const day = /^([1-9]\d{3})-(\d{1,2})-(\d{1,2})$/.exec(node.token.text);
    if (day)
      return ` A date is written DATE(${Number(day[1])},${Number(day[2])},${Number(day[3])}).`;
  }
  if (wanted.includes("number") && node.is === "text" && node.token.text !== "") {
    if (Number.isFinite(Number(node.token.text))) return " A number stands without quotes.";
  }
  if (kind.of === "checkbox" && kind.many !== undefined && wanted.includes("number")) {
    return " COUNTIF(values,TRUE) counts those that are checked.";
  }
  return "";
}

/** Whether a part gives one of these kinds; `who` asks for it. */
export function wants(who: string, wanted: readonly KindName[], part: Part) {
  const { of } = part.kind;
  if (of === "nothing" || wanted.includes(of)) return;
  // That a tick counts as 1 is more than anyone needs to hear.
  const asked = wanted[0] === "number" && wanted[1] === "checkbox" ? [wanted[0]] : wanted;
  throw new Wrong(
    `${who} needs ${asked.map(oneOf).join(" or ")}, and ${whatItIs(part)}.${wayTo(wanted, part)}`,
    part.node,
  );
}

/**
 * What two or more ways through a formula give together. `all` is what decides
 * between them, condition included, as it stands in the line: the rows of a list
 * are only the same as those of another when all of that is.
 */
export function oneKind(parts: readonly Part[], all: string): PartKind {
  const filled = parts.filter(({ kind }) => kind.of !== "nothing");
  const first = filled[0];
  if (!first) return { of: "nothing" };
  for (const part of filled) {
    if (part.kind.of !== first.kind.of) {
      throw new Wrong(
        `This can give ${kindInWords(first.kind)}, and here ${kindInWords(part.kind)}. A Formula gives one kind.`,
        part.node,
      );
    }
  }
  const shared = (what: "many" | "database" | "values") =>
    filled.every(({ kind }) => kind[what] === first.kind[what]) ? first.kind[what] : undefined;
  const several = filled.some(({ kind }) => kind.many !== undefined);
  return {
    of: first.kind.of,
    many: several ? (shared("many") ?? all) : undefined,
    database: shared("database"),
    values: shared("values"),
  };
}

/** The rows that several lists share, when they are to be put together one by one. */
export function sharedRows(parts: readonly Part[]): string | undefined {
  let rows: string | undefined;
  for (const { kind, node } of parts) {
    if (kind.many === undefined || kind.many === rows) continue;
    if (rows !== undefined) {
      throw new Wrong(
        "These are values of other Pages than the ones before, so there are no pairs to put together.",
        node,
      );
    }
    rows = kind.many;
  }
  return rows;
}

type Made = Pick<Part, "kind" | "run" | "perPage">;
/**
 * Puts parts together one by one. Where some are about Tags it is done for their Pages
 * too, and only for those where the others are about the Pages themselves.
 */
export function perPageToo(parts: readonly Part[], make: (parts: readonly Part[]) => Made): Made {
  if (!parts.some(({ perPage }) => perPage)) return make(parts);
  const tried = (some: readonly Part[]) => {
    try {
      return { made: make(some) };
    } catch (error) {
      if (error instanceof Wrong) return { error };
      throw error;
    }
  };
  const own = tried(parts);
  const ofPages = tried(parts.map((part) => ({ ...part, ...part.perPage, perPage: undefined })));
  if (own.made) return { ...own.made, perPage: ofPages.made };
  if (ofPages.made) return ofPages.made;
  throw own.error;
}

export const heightOver = (parts: readonly Part[]) => {
  let height = 0;
  for (const part of parts) height = Math.max(height, part.height);
  return height + 1;
};
