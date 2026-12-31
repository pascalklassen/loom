// How wide the columns of a text are beside each other: in twelfths of the room they share,
// so that an edge between two of them has fixed points, and halves, thirds and quarters are
// among these. Without widths of their own they are equally wide.

import type { Node } from "@tiptap/pm/model";

/** Into how many parts the room is divided. */
export const columnParts = 12;
/** The fewest parts a column has: less is no room for words. */
export const fewestParts = 2;

/** Divides `parts` in proportion, each a whole number and none below the fewest. */
function divided(parts: number, proportions: readonly number[]): number[] {
  const sum = proportions.reduce((all, each) => all + each, 0);
  const ideal = proportions.map((each) => (each / sum) * parts);
  const given = proportions.map(() => fewestParts);
  for (let left = parts - fewestParts * given.length; left > 0; left -= 1) {
    const lacks = ideal.map((each, index) => each - given[index]!);
    given[lacks.indexOf(Math.max(...lacks))]! += 1;
  }
  return given;
}

/** Widths in these proportions as the text keeps them: null when they are equal. */
export function widthsLike(proportions: readonly number[]): number[] | null {
  if (!proportions.every((each) => Number.isFinite(each) && each > 0)) return null;
  const widths = divided(columnParts, proportions);
  return widths.every((each) => each === widths[0]) ? null : widths;
}

/** Whether a text can keep this as widths. */
export const areWidths = (value: unknown): boolean =>
  value === null ||
  (Array.isArray(value) &&
    value.every((each) => Number.isInteger(each) && each >= fewestParts) &&
    value.reduce((all: number, each: number) => all + each, 0) === columnParts);

/**
 * The widths of these columns, or null when they are equally wide. So they are too when a
 * column came or went and nobody said how wide the others are then.
 */
export function ownWidths(columns: Node): readonly number[] | null {
  const widths = columns.attrs["widths"] as readonly number[] | null;
  return widths?.length === columns.childCount ? widths : null;
}

/** How many parts each of these columns has. */
export const widthsOf = (columns: Node): readonly number[] =>
  ownWidths(columns) ??
  Array.from({ length: columns.childCount }, () => columnParts / columns.childCount);

/** The edge behind the column `index` is moved: what that one gains, the next one loses. */
export function withEdgeMoved(widths: readonly number[], index: number, to: number): number[] {
  const both = widths[index]! + widths[index + 1]!;
  const width = Math.min(both - fewestParts, Math.max(fewestParts, to));
  return widths.with(index, width).with(index + 1, both - width);
}

/** The column `index` gets this wide, and the others share the rest as they did. */
export function withWidth(widths: readonly number[], index: number, to: number): number[] {
  return divided(columnParts - to, widths.toSpliced(index, 1)).toSpliced(index, 0, to);
}

/** The widest a column can be beside so many others. */
export const widestBeside = (others: number): number => columnParts - fewestParts * others;
