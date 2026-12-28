/**
 * Where a caret at `at` belongs once `before` has become `after` elsewhere: still
 * beside the same letters, as far as they are there.
 */
export function movedCaret(before: string, after: string, at: number): number {
  const most = Math.min(before.length, after.length);
  let start = 0;
  while (start < most && before[start] === after[start]) start += 1;
  let end = 0;
  while (end < most - start && before.at(-1 - end) === after.at(-1 - end)) end += 1;
  if (at <= start) return at;
  if (at >= before.length - end) return at + after.length - before.length;
  return Math.min(at, after.length - end);
}
