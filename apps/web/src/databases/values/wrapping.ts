// Words in a table's cell that go on in a next line, where their column is set to that.

/** Beside `truncate`. */
export const wrapping = "in-data-wraps:wrap-break-word in-data-wraps:whitespace-normal";

/** Around what a cell shows: its column is as wide as without that, where nobody set its width. */
export const wideAsOneLine =
  "in-[td[data-wraps]:not([data-set])]:w-max in-[td[data-wraps]:not([data-set])]:shrink-0";
