// Syntax colours for Shiki and Monaco, the one place besides tokens.css where
// colour values live. They are here, not in CSS, because Monaco takes only
// literal colours. The entries that aren't the code's own mirror tokens.css
// (tokens.test.ts holds them equal), and every text role meets WCAG AA on
// `background`.

export interface SyntaxPalette {
  // Surfaces, mirrored from tokens.css.
  background: string;
  mutedForeground: string;
  strong: string;
  border: string;
  popover: string;
  muted: string;
  accent: string;
  chosen: string;
  link: string;
  // Text roles.
  foreground: string;
  comment: string;
  keyword: string;
  string: string;
  number: string;
  function: string;
  type: string;
  property: string;
  punctuation: string;
  regexp: string;
  tag: string;
  inserted: string;
  deleted: string;
  // A changed line's fill and the edge at its start, mirrored from tokens.css.
  insertedLine: string;
  deletedLine: string;
  insertedEdge: string;
  deletedEdge: string;
  // Translucent fills: a selection, and a changed word over its line's fill.
  selection: string;
  insertedText: string;
  deletedText: string;
}

/** Palette key to the tokens.css variable it mirrors. */
export const mirroredTokens = {
  background: "background",
  mutedForeground: "muted-foreground",
  strong: "strong",
  border: "border",
  popover: "popover",
  muted: "muted",
  accent: "accent",
  chosen: "chosen",
  link: "link",
  inserted: "added",
  deleted: "destructive",
  insertedLine: "added-line",
  deletedLine: "removed-line",
  insertedEdge: "added-edge",
  deletedEdge: "removed-edge",
} as const satisfies Partial<Record<keyof SyntaxPalette, string>>;

/** Roles drawn as text on `background`; each must meet AA. */
export const textRoles = [
  "foreground",
  "comment",
  "keyword",
  "string",
  "number",
  "function",
  "type",
  "property",
  "punctuation",
  "regexp",
  "tag",
  "inserted",
  "deleted",
] as const satisfies readonly (keyof SyntaxPalette)[];

/**
 * The code's own colours are Relay's, in both themes: keywords in periwinkle-violet,
 * functions in sand, types in sky blue, strings in sage, numbers in apricot,
 * comments in grey italic. Dark uses Relay's values, each nudged in lightness
 * only where it fell short of 5.5:1; the source hex is beside it. Light keeps the same hues, taken deep enough for 5.5:1 on the white page.
 * The headroom over AA (4.5:1) is what lets a diff's fills sit behind code and
 * keep every colour at AA.
 */
export const syntaxPalettes: Record<"light" | "dark", SyntaxPalette> = {
  light: {
    background: "#ffffff",
    mutedForeground: "#6b6a66",
    strong: "#1f1e1c",
    border: "#ecebe8",
    popover: "#ffffff",
    muted: "#f1f0ee",
    accent: "rgb(55 53 47 / 6%)",
    chosen: "rgb(55 53 47 / 9%)",
    link: "#1f66b8",
    foreground: "oklch(0.37 0.012 272)",
    comment: "oklch(0.5 0.016 255)",
    keyword: "oklch(0.5 0.15 304)",
    string: "oklch(0.49 0.095 157)",
    number: "oklch(0.5 0.12 55)",
    function: "oklch(0.48 0.09 82)",
    type: "oklch(0.49 0.11 242)",
    property: "oklch(0.37 0.012 272)", // as plain code, like Relay's identifiers
    punctuation: "oklch(0.45 0.015 277)",
    regexp: "oklch(0.49 0.095 157)", // as strings, like Relay's string escapes
    tag: "oklch(0.5 0.15 304)",
    inserted: "#2b6140",
    deleted: "#b3362c",
    insertedLine: "#edf6ef",
    deletedLine: "#fcf0ee",
    insertedEdge: "#7db892",
    deletedEdge: "#dd8f86",
    selection: "oklch(0.86 0.06 265 / 45%)",
    insertedText: "oklch(0.72 0.12 155 / 14%)",
    deletedText: "oklch(0.7 0.15 22 / 11%)",
  },
  dark: {
    background: "#191919",
    mutedForeground: "#a3a29e",
    strong: "#f3f2f0",
    border: "#2e2e2d",
    popover: "#252525",
    muted: "#272726",
    accent: "rgb(255 255 255 / 5%)",
    chosen: "rgb(255 255 255 / 9%)",
    link: "#7db4ee",
    foreground: "oklch(0.815 0.01 273.3)", // #c0c2c9
    comment: "oklch(0.71 0.014 255.5)", // #81878f, lightened
    keyword: "oklch(0.774 0.097 304.3)", // #c3a6e8
    string: "oklch(0.816 0.05 157.1)", // #a9cdb6
    number: "oklch(0.803 0.079 66.3)", // #e2b588
    function: "oklch(0.852 0.066 89)", // #e0cd9d
    type: "oklch(0.784 0.077 242.4)", // #8dbfe6
    property: "oklch(0.815 0.01 273.3)", // #c0c2c9, Relay's identifiers
    punctuation: "oklch(0.733 0.015 277)", // #a6a8b2
    regexp: "oklch(0.816 0.05 157.1)", // #a9cdb6, as Relay's string escapes
    tag: "oklch(0.774 0.097 304.3)", // #c3a6e8
    inserted: "#a5d3b2",
    deleted: "#f0958b",
    insertedLine: "#1d2920",
    deletedLine: "#2e2120",
    insertedEdge: "#4f8a63",
    deletedEdge: "#a5554d",
    selection: "oklch(0.427 0.045 276.2)", // #484d68
    insertedText: "oklch(0.627 0.094 148.6 / 8%)", // Relay's added line, fainter
    deletedText: "oklch(0.613 0.132 21.7 / 8%)", // Relay's removed line, fainter
  },
};
