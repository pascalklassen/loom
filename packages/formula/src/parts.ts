// The parts of a formula once they are checked: what kind each gives, and how
// it is worked out; with what the signs and the functions ask of them.

import { t } from "@loom/language";
import type { Node } from "./tree.ts";
import { inBrackets } from "./tokens.ts";
import type { KindName, Value } from "./values.ts";
import type { Run, Work } from "./work.ts";
import { Wrong, withHint } from "./wrong.ts";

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

export const oneOf = (kind: KindName): string => t(`formula.kinds.${kind}`);
export const severalOf = (kind: KindName): string => t(`formula.manyOf.${kind}`);
export const kindInWords = ({ of, many }: PartKind): string =>
  many === undefined
    ? t(`formula.kinds.${of}`)
    : t("formula.several", { kinds: t(`formula.manyOf.${of}`) });

/** "Price is text", "Hours holds several numbers". */
export function whatItIs({ node, kind: its }: Part): string {
  const name = node.is === "name" ? node.steps.at(-1)?.name : undefined;
  const kind = kindInWords(its);
  const several = its.many !== undefined;
  if (!name) return t(several ? "formula.theseAre" : "formula.thisIs", { kind });
  return t(several ? "formula.nameHolds" : "formula.nameIs", { name, kind });
}

/** How to get what was asked for from what is there, where that is easily said. */
export function wayTo(wanted: readonly PartKind["of"][], part: Part): string {
  const { node, kind } = part;
  if (kind.of === "pages" && wanted.includes("text") && node.is === "name") {
    const steps = node.steps.map(({ name }) => inBrackets(name));
    const names = [...(node.all ? [`ALL(${inBrackets(node.all.name)})`] : []), ...steps].join(".");
    return t(kind.many === undefined ? "formula.hints.titleIs" : "formula.hints.titlesAre", {
      names,
    });
  }
  if (wanted.includes("date") && node.is === "text") {
    const day = /^([1-9]\d{3})-(\d{1,2})-(\d{1,2})$/.exec(node.token.text);
    if (day) {
      const date = `DATE(${Number(day[1])},${Number(day[2])},${Number(day[3])})`;
      return t("formula.hints.date", { date });
    }
  }
  if (wanted.includes("number") && node.is === "text" && node.token.text !== "") {
    if (Number.isFinite(Number(node.token.text))) return t("formula.hints.number");
  }
  if (kind.of === "checkbox" && kind.many !== undefined && wanted.includes("number")) {
    return t("formula.hints.checked");
  }
  return "";
}

/** Whether a part gives one of these kinds; `who` asks for it. */
export function wants(who: string, wanted: readonly KindName[], part: Part) {
  const { of } = part.kind;
  if (of === "nothing" || wanted.includes(of)) return;
  // That a tick counts as 1 is more than anyone needs to hear.
  const asked = wanted[0] === "number" && wanted[1] === "checkbox" ? [wanted[0]] : wanted;
  const message = t("formula.wrong.needs", {
    who,
    wanted: asked.map(oneOf).join(t("formula.orElse")),
    what: whatItIs(part),
  });
  throw new Wrong(withHint(message, wayTo(wanted, part)), part.node);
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
        t("formula.wrong.mixed", {
          first: kindInWords(first.kind),
          other: kindInWords(part.kind),
        }),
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
      throw new Wrong(t("formula.wrong.noPairs"), node);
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
