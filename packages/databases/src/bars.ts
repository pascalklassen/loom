// The bar beside a Number: how full it is, for the number a row holds.

import type { Property, StoredValue } from "@loom/contract";
import type { Gives } from "./formulas.ts";
import { shownType } from "./values.ts";

type WithBar = Pick<Property, "type" | "bar"> & Gives;

/** Whether its numbers have a bar beside them. A Formula keeps its own while it gives something else. */
export const hasBar = (property: WithBar): property is WithBar & { bar: number } =>
  property.bar !== undefined && shownType(property) === "number";

/** From 0 to 1, null where there is no bar. Over full it is full, and below zero empty: the number says the rest. */
export const barOf = (property: WithBar, value: StoredValue | null | undefined): number | null =>
  hasBar(property) && typeof value === "number"
    ? Math.min(1, Math.max(0, value / property.bar))
    : null;

/** What a bar is full at until the person says otherwise: all of a percentage, or a hundred. */
export const usualBar = ({ look }: Pick<Property, "look">): number =>
  look === "percent" ? 1 : 100;
