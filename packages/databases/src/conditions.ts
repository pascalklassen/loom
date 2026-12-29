// Which rows fit a condition on one of their values.

import { fold, type StoredValue } from "@loom/contract";

/** On one Property, its values as Loom keeps them. All that is given has to hold. */
export interface Condition {
  /** Null for an empty one. */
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
    (from === undefined || (value !== null && value >= from)) &&
    (to === undefined || (value !== null && value <= to))
  );
}

function same(a: StoredValue | null, b: StoredValue | null): boolean {
  if (typeof a === "string" && typeof b === "string") return fold(asLine(a)) === fold(asLine(b));
  // An unticked Checkbox is empty.
  return (a === false ? null : a) === (b === false ? null : b);
}

/** A text as a value has it: one line, no spaces around it. */
export const asLine = (text: string): string => text.replaceAll(/\s+/g, " ").trim();
