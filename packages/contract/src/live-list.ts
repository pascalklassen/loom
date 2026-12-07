// A live list: a subscription whose snapshot is every item and whose deltas
// add, replace or remove one item by id (plan step 3.5). The server builds
// one from a table; the web app folds the deltas into Query.

import { z } from "zod";
import { liveOutput } from "./live.ts";

export type ListDelta<T> = { type: "upsert"; item: T } | { type: "remove"; id: string };

export function listDelta<T extends z.ZodType>(item: T) {
  return z.discriminatedUnion("type", [
    z.object({ type: z.literal("upsert"), item }),
    z.object({ type: z.literal("remove"), id: z.string().min(1) }),
  ]);
}

/** The output schema of a live-list subscription. */
export function liveListOutput<T extends z.ZodType>(item: T) {
  return liveOutput(z.array(item), listDelta(item));
}

/** The list after one delta: an upsert replaces in place or appends. */
export function applyListDelta<T extends { id: string }>(
  items: readonly T[],
  delta: ListDelta<T>,
): T[] {
  if (delta.type === "remove") return items.filter((item) => item.id !== delta.id);
  const index = items.findIndex((item) => item.id === delta.item.id);
  if (index === -1) return [...items, delta.item];
  return items.with(index, delta.item);
}
