// The longest row of things two lists share, in order: what a comparison of two
// texts, by their blocks or their words, starts from.

/** Beyond this many comparisons two lists are taken to share nothing: a book pasted over another. */
const mostWork = 4_000_000;

/** The pairs of places in `a` and `b` that hold the same, both rising. */
export function align<T>(
  a: readonly T[],
  b: readonly T[],
  same: (one: T, other: T) => boolean,
): [number, number][] {
  let start = 0;
  while (start < a.length && start < b.length && same(a[start]!, b[start]!)) start += 1;
  let end = 0;
  while (
    end < Math.min(a.length, b.length) - start &&
    same(a[a.length - 1 - end]!, b[b.length - 1 - end]!)
  ) {
    end += 1;
  }
  const pairs: [number, number][] = [];
  for (let at = 0; at < start; at += 1) pairs.push([at, at]);

  const [rows, columns] = [a.length - start - end, b.length - start - end];
  if (rows * columns <= mostWork) {
    // `shared[row][column]`: how many the rest from there on have in common.
    const width = columns + 1;
    const shared = new Uint32Array((rows + 1) * width);
    const equal = new Uint8Array(rows * columns);
    for (let row = rows - 1; row >= 0; row -= 1) {
      for (let column = columns - 1; column >= 0; column -= 1) {
        const at = row * width + column;
        const matches = same(a[start + row]!, b[start + column]!);
        if (matches) equal[row * columns + column] = 1;
        shared[at] = matches
          ? shared[at + width + 1]! + 1
          : Math.max(shared[at + width]!, shared[at + 1]!);
      }
    }
    for (let row = 0, column = 0; row < rows && column < columns;) {
      const at = row * width + column;
      if (equal[row * columns + column]) {
        pairs.push([start + row, start + column]);
        row += 1;
        column += 1;
      } else if (shared[at + width]! >= shared[at + 1]!) row += 1;
      else column += 1;
    }
  }
  for (let at = end; at > 0; at -= 1) pairs.push([a.length - at, b.length - at]);
  return pairs;
}

/** What lies between those pairs, in order: a run of `a` where a run of `b` is now. */
export function gapsOf(
  pairs: readonly [number, number][],
  lengths: [number, number],
): { a: [number, number]; b: [number, number] }[] {
  const gaps: { a: [number, number]; b: [number, number] }[] = [];
  let [fromA, fromB] = [0, 0];
  for (const [toA, toB] of [...pairs, lengths]) {
    if (toA > fromA || toB > fromB) gaps.push({ a: [fromA, toA], b: [fromB, toB] });
    [fromA, fromB] = [toA + 1, toB + 1];
  }
  return gaps;
}
