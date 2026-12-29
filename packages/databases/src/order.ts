// The person's order of what has a position: which numbers change so that one of
// them stands somewhere else.

import { between } from "@loom/contract";

interface Placed {
  id: string;
  position: number;
}

/**
 * The positions to change so that `item` stands in front of another one, or with
 * null last, among `others`, which come in order: none where it does already.
 */
export function placedAmong<Item extends Placed>(
  others: readonly Item[],
  item: Item,
  before: string | null,
  inOrder: (a: Item, b: Item) => number,
): Map<string, number> {
  const found = before === null ? -1 : others.findIndex((each) => each.id === before);
  const at = found === -1 ? others.length : found;
  const [above, under] = [others[at - 1], others[at]];
  if ((!above || inOrder(above, item) < 0) && (!under || inOrder(item, under) < 0)) {
    return new Map();
  }
  const position = between(above?.position, under?.position);
  if (position !== undefined) return new Map([[item.id, position]]);
  // No number is left between the two.
  const all = others.toSpliced(at, 0, item);
  return new Map(
    all.flatMap((each, index) => (each.position === index ? [] : [[each.id, index] as const])),
  );
}
