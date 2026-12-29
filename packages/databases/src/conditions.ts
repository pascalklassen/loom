// Which rows fit a condition on one of their values.

import { fold, type StoredValue } from "@loom/contract";

/** On one Property, its values as Loom keeps them. All that is given has to hold. */
export interface Condition {
  /** Null for an empty one. Of a list, all that it has to hold: other things may be in it too. */
  is?: StoredValue | null | undefined;
  /** An empty value is not this one either; with null it has to be filled in. */
  not?: StoredValue | null | undefined;
  /** This Number or day, or a later one: never an empty value. */
  from?: StoredValue | undefined;
  /** The same, or an earlier one. */
  to?: StoredValue | undefined;
}

/** Whether a value fits. Texts are the same when Search finds no difference between them. */
export function fits(value: StoredValue | null, { is, not, from, to }: Condition): boolean {
  return (
    (is === undefined || same(value, is)) &&
    (not === undefined || !same(value, not)) &&
    (from === undefined || (isOrdered(value) && value >= from)) &&
    (to === undefined || (isOrdered(value) && value <= to))
  );
}

const isOrdered = (value: StoredValue | null): value is Exclude<StoredValue, string[]> =>
  value !== null && !Array.isArray(value);

function same(a: StoredValue | null, b: StoredValue | null): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return b.every((each) => a.includes(each));
  if (typeof a === "string" && typeof b === "string") return fold(asLine(a)) === fold(asLine(b));
  // An unticked Checkbox is empty.
  return (a === false ? null : a) === (b === false ? null : b);
}

/** Whether two values are one and the same, a list in its order too. */
export const sameValue = (a: StoredValue | null, b: StoredValue | null): boolean =>
  a === b || (Array.isArray(a) && Array.isArray(b) && a.join() === b.join());

/** A text as a value has it: one line, no spaces around it. */
export const asLine = (text: string): string => text.replaceAll(/\s+/g, " ").trim();
