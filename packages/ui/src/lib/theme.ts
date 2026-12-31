// From a theme's file to what Loom draws with: its tokens (styles/tokens.css)
// for both sides, and the colours of code. Mixed here and not by CSS, since
// Monaco and the desktop window's buttons take only literal colours.
//
// tokens.css holds the same values for Loom's own theme, so nothing has to run
// for that one; theme.test.ts beside it holds the two equal.

import { readTheme, type ThemeFile, type ThemeSide } from "@loom/contract";
import atomOne from "../themes/atom-one.json";
import github from "../themes/github.json";
import loom from "../themes/loom.json";
import notion from "../themes/notion.json";
import { atStrength, contrastRatio, linearSrgbOf, mix, readableOn, translucent } from "./colour.ts";

export type Side = "light" | "dark";
const sides = ["light", "dark"] as const;

/** Code's colours, and those of the page around it, for Shiki and Monaco. */
export interface SyntaxPalette {
  // The page's, as its tokens.
  background: string;
  mutedForeground: string;
  strong: string;
  border: string;
  /** What is drawn faintly between code: indent guides, spaces, a diff's empty side. */
  guide: string;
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
  // A changed line's fill and the edge at its start, as their tokens.
  insertedLine: string;
  deletedLine: string;
  insertedEdge: string;
  deletedEdge: string;
  // Translucent fills: a selection, and a changed word over its line's fill.
  selection: string;
  insertedText: string;
  deletedText: string;
}

export interface Theme {
  name: string;
  /** What it was made from. */
  file: ThemeFile;
  light: { tokens: Record<string, string>; code: SyntaxPalette };
  dark: { tokens: Record<string, string>; code: SyntaxPalette };
  /** Code in Monaco, which measures its letters and takes their size in pixels. */
  codeFont: { fontFamily: string; fontSize: number; lineHeight: number };
  /** A row of Code's file tree in pixels, which lays its rows out itself. */
  treeRow: number;
}

/** How much text is mixed into the page. Over 100% goes past the text, away from the page. */
const shares = {
  strong: { light: 1.12, dark: 1.13 },
  secondary: { light: 0.75, dark: 0.71 },
  sidebar: { light: 0.03, dark: 0.04 },
  floating: { light: 0, dark: 0.06 },
  fill: { light: 0.08, dark: 0.07 },
  line: { light: 0.1, dark: 0.11 },
  outline: { light: 0.35, dark: 0.42 },
} as const;

/** How much text shows in a tint, which is laid over any surface. */
const tints = {
  hover: { light: 0.06, dark: 0.06 },
  chosen: { light: 0.09, dark: 0.11 },
  chip: { light: 0.07, dark: 0.07 },
} as const;

/** The line around what floats and its shade, as Loom has them. */
const shadows = {
  light: {
    card: { edge: "rgb(15 15 15 / 6%)", shade: "rgb(15 15 15 / 5%)" },
    float: { edge: "rgb(15 15 15 / 6%)", shade: "rgb(15 15 15 / 14%)" },
  },
  dark: {
    card: { edge: "rgb(255 255 255 / 8%)", shade: "rgb(0 0 0 / 25%)" },
    float: { edge: "rgb(255 255 255 / 9%)", shade: "rgb(0 0 0 / 50%)" },
  },
};

/**
 * In pixels: a row in a side area, one in a list on a page, one of the file tree, and a
 * button or a field. A roomy theme has more room around those, not larger ones.
 */
const heights = {
  compact: { row: 26, listRow: 32, treeRow: 24, control: 28 },
  normal: { row: 30, listRow: 38, treeRow: 28, control: 32 },
  roomy: { row: 36, listRow: 44, treeRow: 34, control: 32 },
} as const;

/** The fonts Loom brings, by their plain names. */
const bundledFonts: Record<string, string> = {
  Inter: "Inter Variable",
  "JetBrains Mono": "JetBrains Mono Variable",
  Literata: "Literata Variable",
};
const family = (name: string) =>
  `"${Object.hasOwn(bundledFonts, name) ? bundledFonts[name] : name}"`;
const interfaceFont = `${family("Inter")}, ui-sans-serif, system-ui, sans-serif`;
const codeFont = `${family("JetBrains Mono")}, ui-monospace, monospace`;
/** The fonts a Page may have by its own look: those Loom brings. */
export const pageFonts = {
  sans: interfaceFont,
  serif: `${family("Literata")}, ui-serif, Georgia, serif`,
  mono: codeFont,
} as const;
/** A font, and Loom's own for a device without it. */
const fontOr = (name: string | undefined, own: string) =>
  name === undefined || own.startsWith(family(name)) ? own : `${family(name)}, ${own}`;

const rem = (pixels: number) => `${pixels / 16}rem`;

/** The default theme's file; what another leaves out comes from here. */
export const base = readTheme(loom).theme as Required<ThemeFile> &
  Record<Side, Required<ThemeSide>>;

/** What a theme's file comes to, whatever it leaves out. */
export function resolveTheme(file: ThemeFile): Theme {
  const size = file.fonts?.size ?? base.fonts.size!;
  const scale = size / base.fonts.size!;
  const tall = heights[file.density ?? base.density];
  const interfaceStack = fontOr(file.fonts?.interface, interfaceFont);
  const codeStack = fontOr(file.fonts?.code, codeFont);
  const alike = {
    radius: rem(file.roundness ?? base.roundness),
    "interface-font": interfaceStack,
    "page-font": file.fonts?.page ? fontOr(file.fonts.page, interfaceFont) : interfaceStack,
    "code-font": codeStack,
    "text-scale": String(Number(scale.toFixed(4))),
    "row-height": rem(tall.row),
    "list-row-height": rem(tall.listRow),
    "control-height": rem(tall.control),
  };
  const on = (side: Side) => {
    const colours = coloursOf(file[side] ?? {}, side);
    const line = atStrength(colours.page, colours.line, file.lines ?? base.lines);
    const tokens = {
      ...tokensOf(colours, line, side),
      ...shadowsOf(file, side, colours, line),
      ...alike,
    };
    return { tokens, code: paletteOf(colours, line, guideOf(colours, side)) };
  };
  return {
    name: file.name ?? "Unnamed",
    file,
    light: on("light"),
    dark: on("dark"),
    // Half a pixel under the 14 px body, as JetBrains Mono's letters are larger than Inter's.
    codeFont: {
      fontFamily: codeStack,
      fontSize: 13.5 * scale,
      lineHeight: Math.round(22 * scale),
    },
    treeRow: tall.treeRow,
  };
}

/** Roles drawn as text on `background`; each of a theme Loom ships must meet AA. */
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

/** Every colour of a side: its own, or mixed from its page and text, or Loom's. */
function coloursOf(own: ThemeSide, side: Side): Required<ThemeSide> {
  const theirs = base[side];
  const colours = {
    ...theirs,
    ...own,
    button: own.button ?? own.link ?? theirs.button,
    code: { ...theirs.code, ...own.code },
  };
  // A field looks as the rest of its theme does, never as Loom's own.
  const withFields = () => ({
    ...colours,
    fieldLine: own.fieldLine ?? colours.outline,
    fieldFocus: own.fieldFocus ?? colours.secondary,
  });
  // With neither of the two there is nothing to mix from: Loom's look stands as it was picked.
  if (own.page === undefined && own.text === undefined) return withFields();
  const { page, text } = colours;
  for (const name of Object.keys(shares) as (keyof typeof shares)[]) {
    colours[name] = own[name] ?? mix(page, text, shares[name][side]);
  }
  for (const name of Object.keys(tints) as (keyof typeof tints)[]) {
    colours[name] = own[name] ?? translucent(text, tints[name][side]);
  }
  return withFields();
}

/**
 * What is written on a button's colour: white where that reads well (WCAG AA), else black,
 * which then does. Under the pointer the button moves away from its text, so it reads no worse.
 */
export function onButton(button: string): { text: string; hover: string } {
  const [white, black] = ["#ffffff", "#000000"] as const;
  const isWhite = contrastRatio(linearSrgbOf(white), linearSrgbOf(button)) >= 4.5;
  return { text: isWhite ? white : black, hover: mix(button, isWhite ? black : white, 0.12) };
}

/** How much of the button's colour is in the pale one, and in that under the pointer. */
const pale = {
  light: { fill: 0.14, hover: 0.22 },
  dark: { fill: 0.3, hover: 0.45 },
} as const;

/**
 * The pale button on this page, as tokens: its words are in the button's colour, lighter or
 * darker until they read well (WCAG AA), under the pointer too.
 */
export function paleButton(button: string, page: string, side: Side): Record<string, string> {
  const [fill, hover] = [pale[side].fill, pale[side].hover].map((share) =>
    mix(page, button, share),
  ) as [string, string];
  const words = readableOn(button, [fill, hover].map(linearSrgbOf), 4.5);
  return {
    "primary-pale": fill,
    "primary-pale-foreground": words ?? onButton(fill).text,
    "primary-pale-hover": hover,
  };
}

/** The colours under the names tokens.css gives them. */
function tokensOf(colours: Required<ThemeSide>, line: string, side: Side): Record<string, string> {
  const button = onButton(colours.button);
  return {
    background: colours.page,
    foreground: colours.text,
    strong: colours.strong,
    "muted-foreground": colours.secondary,
    muted: colours.fill,
    popover: colours.floating,
    sidebar: colours.sidebar,
    accent: colours.hover,
    chosen: colours.chosen,
    chip: colours.chip,
    selected: colours.selected,
    border: line,
    input: colours.outline,
    field: colours.field,
    "field-line": colours.fieldLine,
    "field-focus": colours.fieldFocus,
    link: colours.link,
    primary: colours.button,
    "primary-foreground": button.text,
    "primary-hover": button.hover,
    ...paleButton(colours.button, colours.page, side),
    "needs-you": colours.needsYou,
    "needs-you-foreground": colours.needsYouText,
    working: colours.working,
    "working-foreground": colours.workingText,
    ready: colours.ready,
    "ready-foreground": colours.readyText,
    destructive: colours.error,
    "added-line": colours.addedLine,
    "added-edge": colours.addedEdge,
    "removed-line": colours.removedLine,
    "removed-edge": colours.removedEdge,
    "row-red": colours.rowRed,
    "row-amber": colours.rowAmber,
    "row-green": colours.rowGreen,
    highlight: colours.highlight,
    "tag-red": colours.tagRed,
    "tag-orange": colours.tagOrange,
    "tag-yellow": colours.tagYellow,
    "tag-green": colours.tagGreen,
    "tag-teal": colours.tagTeal,
    "tag-blue": colours.tagBlue,
    "tag-purple": colours.tagPurple,
    "tag-pink": colours.tagPink,
    "icon-red": colours.iconRed,
    "icon-orange": colours.iconOrange,
    "icon-yellow": colours.iconYellow,
    "icon-green": colours.iconGreen,
    "icon-teal": colours.iconTeal,
    "icon-blue": colours.iconBlue,
    "icon-purple": colours.iconPurple,
    "icon-pink": colours.iconPink,
    "project-1": colours.project1,
    "project-2": colours.project2,
    "project-3": colours.project3,
    "project-4": colours.project4,
    "project-5": colours.project5,
    "project-6": colours.project6,
    "chart-1": colours.chart1,
    "chart-2": colours.chart2,
    "chart-3": colours.chart3,
    "chart-4": colours.chart4,
  };
}

/**
 * A line around the thing, as strong as lines are, and its shade, as strong as
 * shadows are. Without either, nothing would tell a menu from the page.
 */
function shadowsOf(
  file: ThemeFile,
  side: Side,
  colours: Required<ThemeSide>,
  line: string,
): Record<string, string> {
  const isLooms = (["page", "text", "line"] as const).every(
    (name) => colours[name] === base[side][name],
  );
  const lines = file.lines ?? base.lines;
  const strength = file.shadows ?? base.shadows;
  const shadow = (of: "card" | "float", offset: string) => {
    const { edge, shade } = shadows[side][of];
    const around = isLooms ? translucent(edge, lines) : line;
    const under = strength === 0 ? "" : `, ${offset} ${translucent(shade, strength)}`;
    return `0 0 0 1px ${around}${under}`;
  };
  return {
    "shadow-of-card": shadow("card", "0 2px 6px"),
    "shadow-of-float": shadow("float", "0 8px 28px"),
  };
}

/** Loom's own line, or one as soft on this page: a theme's own lines may be black. */
function guideOf({ page, text }: Required<ThemeSide>, side: Side): string {
  const isLooms = page === base[side].page && text === base[side].text;
  return isLooms ? base[side].line : mix(page, text, shares.line[side]);
}

function paletteOf(colours: Required<ThemeSide>, line: string, guide: string): SyntaxPalette {
  const code = colours.code as Required<typeof colours.code>;
  const { text, addedWord, removedWord, ...own } = code;
  return {
    ...own,
    background: colours.page,
    mutedForeground: colours.secondary,
    strong: colours.strong,
    border: line,
    guide,
    popover: colours.floating,
    muted: colours.fill,
    accent: colours.hover,
    chosen: colours.chosen,
    link: colours.link,
    foreground: text,
    inserted: colours.readyText,
    deleted: colours.error,
    insertedLine: colours.addedLine,
    deletedLine: colours.removedLine,
    insertedEdge: colours.addedEdge,
    deletedEdge: colours.removedEdge,
    insertedText: addedWord,
    deletedText: removedWord,
  };
}

export const loomTheme = resolveTheme(readTheme(loom).theme);

/** The themes Loom ships, by the id the `theme` setting keeps, in the order Settings lists them. */
export const shippedThemes: Record<string, Theme> = {
  loom: loomTheme,
  notion: resolveTheme(readTheme(notion).theme),
  github: resolveTheme(readTheme(github).theme),
  "atom-one": resolveTheme(readTheme(atomOne).theme),
};

/**
 * The stylesheet that lays a theme over tokens.css: every token in which it
 * differs from Loom's own, for both sides. Empty for Loom's own.
 */
export function themeCss(theme: Theme): string {
  const names = Object.keys(loomTheme.light.tokens).filter((name) =>
    sides.some((side) => theme[side].tokens[name] !== loomTheme[side].tokens[name]),
  );
  if (names.length === 0) return "";
  // `html:root` outweighs tokens.css wherever this stands in the page.
  return sides
    .map((side) => {
      const values = names.map((name) => `--${name}:${theme[side].tokens[name]};`).join("");
      return `html:root${side === "dark" ? ".dark" : ""}{${values}}`;
    })
    .join("");
}
