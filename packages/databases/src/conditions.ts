// Which rows fit a condition on one of their values.

import { fold, spanOf, type Day, type StoredValue } from "@loom/contract";
import { isWithin } from "./dates.ts";

/** On one Property, its values as Loom keeps them. All that is given has to hold. */
export interface Condition {
  /**
   * Null for an empty one. Of a list, all that it has to hold: other things may be in it too.
   * A day is any of those that a Date is on.
   */
  is?: StoredValue | null | undefined;
  /** An empty value is not this one either; with null it has to be filled in. */
  not?: StoredValue | null | undefined;
  /** This Number, or a larger one: never an empty value. A Date is on this day or a later one. */
  from?: StoredValue | undefined;
  /** The same, or a smaller one. A Date is on this day or an earlier one. */
  to?: StoredValue | undefined;
  /** A Date is over before this day. */
  endsBefore?: Day | undefined;
  /** A Date begins after this day. */
  beginsAfter?: Day | undefined;
}

/** Whether a value fits. Texts are the same when Search finds no difference between them. */
export function fits(
  value: StoredValue | null,
  { is, not, from, to, endsBefore, beginsAfter }: Condition,
): boolean {
  return (
    (is === undefined || same(value, is)) &&
    (not === undefined || !same(value, not)) &&
    ((from === undefined && to === undefined) || isBetween(value, from, to)) &&
    (endsBefore === undefined || isBefore(value, endsBefore)) &&
    (beginsAfter === undefined || isAfter(value, beginsAfter))
  );
}

function isBetween(value: StoredValue | null, from?: StoredValue, to?: StoredValue): boolean {
  if (typeof value === "number") {
    return !(typeof from === "number" && value < from) && !(typeof to === "number" && value > to);
  }
  const span = spanOf(value);
  return span !== null && isWithin(span, spanOf(from)?.from, spanOf(to)?.to);
}

function isBefore(value: StoredValue | null, day: Day): boolean {
  const span = spanOf(value);
  return span !== null && span.to < day;
}

function isAfter(value: StoredValue | null, day: Day): boolean {
  const span = spanOf(value);
  return span !== null && span.from > day;
}

function same(a: StoredValue | null, b: StoredValue | null): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return b.every((each) => a.includes(each));
  if (typeof a === "string" && typeof b === "string") {
    const asked = spanOf(b);
    const held = asked && b.length === asked.from.length ? spanOf(a) : null;
    return held ? isWithin(held, b, b) : fold(asLine(a)) === fold(asLine(b));
  }
  // An unticked Checkbox is empty.
  return (a === false ? null : a) === (b === false ? null : b);
}

/** Whether two values are one and the same, a list in its order too. */
export const sameValue = (a: StoredValue | null, b: StoredValue | null): boolean =>
  a === b || (Array.isArray(a) && Array.isArray(b) && a.join() === b.join());

/** A text as a value has it: one line, no spaces around it. */
export const asLine = (text: string): string => text.replaceAll(/\s+/g, " ").trim();
