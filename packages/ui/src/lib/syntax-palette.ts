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

export const syntaxPalettes: Record<"light" | "dark", SyntaxPalette> = {
  light: {
    background: "oklch(1 0 0)",
    foreground: "oklch(0.25 0.012 255)",
    mutedForeground: "oklch(0.49 0.016 255)",
    border: "oklch(0.9 0.009 255)",
    popover: "oklch(1 0 0)",
    muted: "oklch(0.97 0.004 255)",
    comment: "oklch(0.52 0.02 255)",
    keyword: "oklch(0.52 0.19 15)",
    string: "oklch(0.43 0.12 255)",
    number: "oklch(0.5 0.15 250)",
    function: "oklch(0.5 0.18 300)",
    type: "oklch(0.5 0.12 55)",
    property: "oklch(0.47 0.11 230)",
    punctuation: "oklch(0.42 0.015 255)",
    regexp: "oklch(0.5 0.12 165)",
    tag: "oklch(0.5 0.13 150)",
    inserted: "oklch(0.5 0.13 150)",
    deleted: "oklch(0.52 0.19 25)",
    selection: "oklch(0.53 0.17 256 / 20%)",
    insertedText: "oklch(0.75 0.15 150 / 30%)",
    deletedText: "oklch(0.7 0.18 25 / 25%)",
    insertedLine: "oklch(0.8 0.12 150 / 15%)",
    deletedLine: "oklch(0.75 0.15 25 / 12%)",
  },
  dark: {
    background: "oklch(0.27 0.012 255)",
    foreground: "oklch(0.8 0.022 250)",
    mutedForeground: "oklch(0.69 0.02 250)",
    border: "oklch(0.38 0.015 255)",
    popover: "oklch(0.31 0.014 255)",
    muted: "oklch(0.32 0.014 255)",
    comment: "oklch(0.66 0.02 250)",
    keyword: "oklch(0.72 0.14 15)",
    string: "oklch(0.79 0.08 240)",
    number: "oklch(0.77 0.11 245)",
    function: "oklch(0.77 0.12 300)",
    type: "oklch(0.79 0.11 65)",
    property: "oklch(0.77 0.09 225)",
    punctuation: "oklch(0.7 0.015 250)",
    regexp: "oklch(0.78 0.1 170)",
    tag: "oklch(0.77 0.13 150)",
    inserted: "oklch(0.77 0.13 150)",
    deleted: "oklch(0.72 0.15 25)",
    selection: "oklch(0.6 0.13 256 / 35%)",
    insertedText: "oklch(0.65 0.15 150 / 28%)",
    deletedText: "oklch(0.62 0.18 25 / 28%)",
    insertedLine: "oklch(0.6 0.12 150 / 15%)",
    deletedLine: "oklch(0.6 0.15 25 / 15%)",
  },
};
