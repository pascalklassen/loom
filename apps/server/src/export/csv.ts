// Rows as a CSV file (RFC 4180), which spreadsheets open.

/** What a spreadsheet takes for a formula and works out, were it the start of a cell. */
const asFormula = /^\s*[=+\-@＝＋－＠]/;

/**
 * A cell. Words that would be a formula get an apostrophe before them: they may be
 * copied from anywhere, and a formula can open a program or send a cell to a website.
 * A number is safe as it is, a negative one too.
 */
function cell(value: string | number): string {
  if (typeof value === "number") return String(value);
  const text = asFormula.test(value) ? `'${value}` : value;
  return /[",;\r\n\t]|^\s|\s$/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** With the mark that has Excel read it as UTF-8, or "Übergabe" would come out wrong. */
export const csvOf = (rows: readonly (readonly (string | number)[])[]): string =>
  `\ufeff${rows.map((cells) => `${cells.map(cell).join(",")}\r\n`).join("")}`;
