// Syntax colours for Shiki and Monaco, the one place besides tokens.css where
// colour values live. They are here, not in CSS, because Monaco takes only
// literal colours. The surface entries mirror tokens.css (tokens.test.ts holds
// them equal), and every text role meets WCAG AA on `background`.

export interface SyntaxPalette {
  // Surfaces, mirrored from tokens.css.
  background: string;
  foreground: string;
  mutedForeground: string;
  border: string;
  popover: string;
  muted: string;
  // Text roles.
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
  // Translucent fills.
  selection: string;
  insertedText: string;
  deletedText: string;
  insertedLine: string;
  deletedLine: string;
}

/** Palette key to the tokens.css variable it mirrors. */
export const mirroredTokens = {
  background: "background",
  foreground: "foreground",
  mutedForeground: "muted-foreground",
  border: "border",
  popover: "popover",
  muted: "muted",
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
 * Both themes take Relay's code colours (docs/decisions/ui-and-editor.md,
 * "Palette"): keywords in periwinkle-violet, functions in sand, types in sky
 * blue, strings in sage, numbers in apricot, comments in grey italic. Dark
 * uses Relay's values, each nudged in lightness only where it was under 5.5:1
 * on Loom's background; the source hex is beside it. Light keeps the same
 * hues, taken deep enough for 5.5:1 on the white page. The headroom over AA
 * (4.5:1) is what lets a diff's fills sit behind code and keep every colour
 * at AA.
 */
export const syntaxPalettes: Record<"light" | "dark", SyntaxPalette> = {
  light: {
    background: "oklch(0.995 0.001 271)",
    foreground: "oklch(0.37 0.012 272)",
    mutedForeground: "oklch(0.49 0.014 271)",
    border: "oklch(0.885 0.006 271)",
    popover: "oklch(1 0 0)",
    muted: "oklch(0.965 0.003 271)",
    comment: "oklch(0.5 0.016 255)",
    keyword: "oklch(0.5 0.15 304)",
    string: "oklch(0.49 0.095 157)",
    number: "oklch(0.5 0.12 55)",
    function: "oklch(0.48 0.09 82)",
    type: "oklch(0.49 0.11 242)",
    property: "oklch(0.37 0.012 272)", // the body text, as Relay's identifiers
    punctuation: "oklch(0.45 0.015 277)",
    regexp: "oklch(0.49 0.095 157)", // as strings, like Relay's string escapes
    tag: "oklch(0.5 0.15 304)",
    inserted: "oklch(0.49 0.1 155)", // --added
    deleted: "oklch(0.525 0.165 22)", // --destructive
    selection: "oklch(0.86 0.06 265 / 45%)",
    insertedText: "oklch(0.72 0.12 155 / 14%)",
    deletedText: "oklch(0.7 0.15 22 / 11%)",
    insertedLine: "oklch(0.8 0.09 155 / 18%)",
    deletedLine: "oklch(0.78 0.1 22 / 14%)",
  },
  dark: {
    background: "oklch(0.231 0.006 271.2)",
    foreground: "oklch(0.815 0.01 273.3)",
    mutedForeground: "oklch(0.674 0.014 271.2)",
    border: "oklch(0.314 0.009 276.8)",
    popover: "oklch(0.269 0.008 274.7)",
    muted: "oklch(0.269 0.008 274.7)",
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
    inserted: "oklch(0.796 0.07 161.2)", // #94cbae
    deleted: "oklch(0.753 0.097 20.4)", // #e69695
    selection: "oklch(0.427 0.045 276.2)", // #484d68
    insertedText: "oklch(0.627 0.094 148.6 / 8%)", // Relay's added line, fainter
    deletedText: "oklch(0.613 0.132 21.7 / 8%)", // Relay's removed line, fainter
    insertedLine: "oklch(0.627 0.094 148.6 / 16.9%)", // #5e98682b
    deletedLine: "oklch(0.613 0.132 21.7 / 14.5%)", // #c7606025
  },
};
