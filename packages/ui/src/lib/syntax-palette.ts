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
 * One Light and One Dark's syntax colours (docs/decisions/ui-and-editor.md,
 * "Palette"), each nudged in lightness only where it was under 5.5:1 on Loom's
 * background; the theme's hex is beside it. The headroom over AA (4.5:1) is
 * what lets a diff's fills sit behind code and keep every colour at AA.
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
    background: "oklch(0.293 0.016 264.3)",
    foreground: "oklch(0.762 0.02 263)",
    mutedForeground: "oklch(0.701 0.021 263)",
    border: "oklch(0.218 0.01 268.2)",
    popover: "oklch(0.263 0.013 258.4)",
    muted: "oklch(0.312 0.018 262.2)",
    comment: "oklch(0.714 0.016 264.4)", // #7f848e, lightened
    keyword: "oklch(0.733 0.164 318.2)", // #c678dd, lightened
    string: "oklch(0.768 0.11 133)", // #98c379
    number: "oklch(0.727 0.095 63.8)", // #d19a66
    function: "oklch(0.73 0.121 245.3)", // #61afef
    type: "oklch(0.825 0.097 82.3)", // #e5c07b
    property: "oklch(0.732 0.145 17)", // #e06c75, lightened
    punctuation: "oklch(0.762 0.02 263)", // #abb2bf
    regexp: "oklch(0.723 0.092 206.3)", // #56b6c2
    tag: "oklch(0.732 0.145 17)", // #e06c75, lightened
    inserted: "oklch(0.768 0.11 133)", // #98c379
    deleted: "oklch(0.732 0.145 17)", // #e06c75, lightened
    selection: "oklch(0.54 0.095 170 / 35%)",
    insertedText: "oklch(0.65 0.13 133 / 7%)",
    deletedText: "oklch(0.62 0.16 17 / 10%)",
    insertedLine: "oklch(0.6 0.11 133 / 6%)",
    deletedLine: "oklch(0.6 0.14 17 / 7%)",
  },
};
