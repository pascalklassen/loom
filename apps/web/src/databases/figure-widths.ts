// How wide the figures of a View stand on the grid of twelve, where their Page's look says so.

const grid = 12;
/** What one takes that no width was said for: four of them fill a row. */
const usual = 3;

/** How much of the grid each takes: those of a row share what is left of it, so every row is full. */
export function spansOf(widths: readonly number[]): number[] {
  const rows: number[][] = [[]];
  for (const width of widths) {
    const row = rows.at(-1)!;
    if (sum(row) + width > grid) rows.push([width]);
    else row.push(width);
  }
  return rows.flatMap((row) => {
    const edges = row.map((_, index) =>
      Math.round((sum(row.slice(0, index + 1)) * grid) / sum(row)),
    );
    return edges.map((edge, index) => edge - (edges[index - 1] ?? 0));
  });
}

/** The same where the room is that of two side by side: a narrow one takes half of it. */
export const halvesOf = (widths: readonly number[]): number[] =>
  spansOf(widths.map((width) => (width <= grid / 2 ? grid / 2 : grid)));

/** The width of each figure; null where none of them has one, which then share their room. */
export function widthsOfFigures(
  names: readonly string[],
  widthOf: (name: string) => number | undefined,
): number[] | null {
  const said = names.map(widthOf);
  return said.some((width) => width !== undefined) ? said.map((width) => width ?? usual) : null;
}

const sum = (row: readonly number[]): number => row.reduce((all, each) => all + each, 0);
