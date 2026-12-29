// When two names are the same: of Properties, of the values of one, of Views, and of
// Databases in a line. The one place that says so, for what a Database allows, for the names
// in a Formula and for those Claude gives. Whoever set one up twice couldn't tell them apart.

import { folded } from "./values.ts";

/** Capitals don't count, nor how a letter is put together, ß or ss, and how many spaces there are. */
export const plainName = (name: string): string => folded(name.replaceAll(/\s+/g, " ").trim());

export const sameName = (a: string, b: string): boolean => plainName(a) === plainName(b);

/**
 * The one that has this name. A Database can have two that count as the same, from before
 * they did: the one that is called just so is meant then, or that differs in capitals alone.
 */
export function oneCalled<Named extends { name: string }>(
  all: readonly Named[],
  name: string,
): Named | undefined {
  const exact = all.find((each) => each.name === name);
  if (exact) return exact;
  const wanted = plainName(name);
  const same = all.filter((each) => plainName(each.name) === wanted);
  if (same.length < 2) return same[0];
  return same.find((each) => small(each.name) === small(name)) ?? same[0];
}
const small = (name: string) => name.trim().toLowerCase();
