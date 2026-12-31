// The other side of a link: a Property that shows which rows link to its own row by another
// Property, and holds nothing itself. What is changed through it is changed in those rows.

import type { Property } from "@loom/contract";

/**
 * What rows get for a link, so that those that link to a Page by it are `now` and no others:
 * one that comes keeps what else it links to, unless that is one Page at most.
 */
export function linksThrough(
  { id, single = false }: Pick<Property, "id" | "single">,
  to: string,
  {
    before,
    now,
    linksOf,
  }: {
    before: readonly string[];
    now: readonly string[];
    /** What a row links to by it. */
    linksOf: (row: string) => readonly string[];
  },
): { page: string; values: Record<string, string[] | null> }[] {
  const come = now.filter((row) => !before.includes(row));
  const go = before.filter((row) => !now.includes(row));
  return [
    ...come.map((row) => ({
      page: row,
      values: { [id]: single ? [to] : [...linksOf(row).filter((link) => link !== to), to] },
    })),
    ...go.map((row) => {
      const left = linksOf(row).filter((link) => link !== to);
      return { page: row, values: { [id]: left.length > 0 ? left : null } };
    }),
  ];
}
