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
 * Light: One Light's syntax colours. Dark: Relay's code colours
 * (docs/decisions/ui-and-editor.md, "Palette"): keywords in periwinkle,
 * functions in sand, types in sky blue, strings in sage, numbers in apricot,
 * comments in grey italic. Each is nudged in lightness only where it was under
 * 5.5:1 on Loom's background; the source hex is beside it. The headroom over
 * AA (4.5:1) is what lets a diff's fills sit behind code and keep every colour
 * at AA.
 */
export const syntaxPalettes: Record<"light" | "dark", SyntaxPalette> = {
  light: {
    background: "oklch(0.985 0 0)",
    foreground: "oklch(0.35 0.014 274.5)",
    mutedForeground: "oklch(0.508 0.016 272.5)",
    border: "oklch(0.892 0 0)",
    popover: "oklch(1 0 0)",
    muted: "oklch(0.955 0 0)",
    comment: "oklch(0.51 0.009 278.6)", // #a0a1a7, darkened
    keyword: "oklch(0.524 0.211 328.8)", // #a626a4
    string: "oklch(0.496 0.142 143.5)", // #50a14f, darkened
    number: "oklch(0.514 0.116 76.9)", // #986801, darkened
    function: "oklch(0.519 0.193 263.2)", // #4078f2, darkened
    type: "oklch(0.514 0.138 76.2)", // #c18401, darkened
    property: "oklch(0.531 0.179 28.3)", // #e45649, darkened
    punctuation: "oklch(0.35 0.014 274.5)", // #383a42
    regexp: "oklch(0.501 0.127 237.2)", // #0184bc, darkened
    tag: "oklch(0.531 0.179 28.3)", // #e45649, darkened
    inserted: "oklch(0.496 0.142 143.5)", // #50a14f, darkened
    deleted: "oklch(0.531 0.179 28.3)", // #e45649, darkened
    selection: "oklch(0.53 0.1 168 / 20%)",
    insertedText: "oklch(0.75 0.15 143 / 16%)",
    deletedText: "oklch(0.7 0.18 28 / 10%)",
    insertedLine: "oklch(0.8 0.12 143 / 15%)",
    deletedLine: "oklch(0.75 0.15 28 / 9%)",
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
