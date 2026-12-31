// Which text a theme sets on which surface, and how well each reads. A theme
// Loom ships has to meet WCAG AA in every pair (tokens.test.ts); of the
// person's own, Settings lists the pairs that don't.

import { optionColours } from "@loom/contract";
import { numberFormat, t } from "@loom/language";
import { contrastRatio, linearSrgbOf, over, parseColour } from "./colour.ts";
import { textRoles, type Side, type SyntaxPalette, type Theme } from "./theme.ts";

/** WCAG AA for text of Loom's sizes. */
export const readable = 4.5;

export interface TextPair {
  text: string;
  /** What it is set on, or what lies under `row`. */
  on: string;
  /** A translucent fill between the two: a row under the pointer, a chosen one, a chip, a field. */
  row?: string;
  ratio: number;
}

/** Surfaces text is set on directly, besides each surface's own `-foreground`. */
export const textSurfaces = ["background", "card", "muted", "popover", "sidebar"];

/** Surfaces that hold rows, which the pointer or a choice fills with a translucent tone. */
export const rowSurfaces = ["background", "popover", "sidebar"];

/**
 * Text tokens the kit and the workbench put on every surface: body and strong
 * text, captions, links, the git status colours (modified, added, and removed
 * or conflicted, which is `destructive`), healthy (`ok`), and the three
 * statuses as marks.
 */
export const surfaceText = [
  "foreground",
  "strong",
  "muted-foreground",
  "link",
  "destructive",
  "modified",
  "added",
  "ok",
  "needs-you-foreground",
  "working-foreground",
  "ready-foreground",
];

/** What a coloured row is set on, whose captions step up to the body text. */
export const rowFills = ["row-red", "row-amber", "row-green"];
/** What a value of a Choice or of Tags is set on that the person gave a colour. */
export const tagFills = optionColours.map((colour) => `tag-${colour}`);
/** What is pressed in such a row, under the pointer. */
const pressedText = ["foreground", "strong", "link"];
/** What stands on a highlight; its captions step up to the body text as well (page.css). */
export const highlightedText = ["foreground", "link"];
/** What is typed in a field, and its placeholder. */
export const fieldText = ["foreground", "muted-foreground"];

/**
 * Every X / X-foreground pair, plus text tokens the kit puts on several
 * surfaces, by their names in tokens.css. A pair is left out where `tokens`
 * lacks one of its names: a theme's own hold none that only stands for another.
 */
export function textPairs(tokens: ReadonlyMap<string, string>): TextPair[] {
  const colour = (name: string) => linearSrgbOf(tokens.get(name)!);
  const pair = (text: string, on: string): TextPair[] =>
    tokens.has(text) && tokens.has(on)
      ? [{ text, on, ratio: contrastRatio(colour(text), colour(on)) }]
      : [];
  const onRow = (text: string, row: string, on: string): TextPair[] =>
    tokens.has(text)
      ? [
          {
            text,
            on,
            row,
            ratio: contrastRatio(colour(text), over(tokens.get(row)!, colour(on))),
          },
        ]
      : [];
  const names = [...tokens.keys()];
  const partnered = names
    .filter((name) => name.endsWith("-foreground"))
    .map((name): [string, string] => [name, name.replace(/-foreground$/, "")])
    .filter(([, surface]) => tokens.has(surface))
    .filter(([, surface]) => parseColour(tokens.get(surface)!).alpha === 1)
    .flatMap(([text, surface]) => pair(text, surface));
  const onSurfaces = surfaceText.flatMap((text) =>
    textSurfaces.flatMap((surface) => pair(text, surface)),
  );
  // The captions of a chosen row, and of a selected block, step up to the body text (`chosen-row`):
  // secondary text would miss AA on its fill.
  const onRows = rowSurfaces.flatMap((surface) => [
    ...surfaceText.flatMap((text) => onRow(text, "accent", surface)),
    ...onRow("foreground", "chip", surface),
    ...(tokens.has("field") ? fieldText.flatMap((text) => onRow(text, "field", surface)) : []),
    ...surfaceText
      .filter((text) => text !== "muted-foreground")
      .flatMap((text) => [...onRow(text, "chosen", surface), ...onRow(text, "selected", surface)]),
  ]);
  // A Project's initial on its mark's swatch.
  const marks = names
    .filter((name) => /^project-\d$/.test(name))
    .flatMap((swatch) => pair("strong", swatch));
  // A diff's line numbers.
  const numbers = ["added-line", "removed-line"].flatMap((fill) => pair("muted-foreground", fill));
  const onRowFills = rowFills.flatMap((fill) => [
    ...surfaceText
      .filter((text) => text !== "muted-foreground")
      .flatMap((text) => pair(text, fill)),
    ...(tokens.has(fill) ? pressedText.flatMap((text) => onRow(text, "accent", fill)) : []),
  ]);
  const onTags = tagFills.flatMap((fill) => pair("foreground", fill));
  const onHighlight = highlightedText.flatMap((text) => pair(text, "highlight"));
  return [
    ...partnered,
    ...onSurfaces,
    ...onRows,
    ...marks,
    ...numbers,
    ...onRowFills,
    ...onHighlight,
    ...onTags,
  ];
}

type CodeSurface = "page" | "block" | `${"inserted" | "deleted"}${"Line" | "Word"}`;

/**
 * Code on what it is set on: the page, a code block in the sidebar's tone, and
 * in a diff a changed line's fill with a changed word's over that (Monaco, and
 * @pierre/diffs through chats/edit-diff.tsx).
 */
export function codePairs(
  sidebar: string,
  code: SyntaxPalette,
): { role: (typeof textRoles)[number]; on: CodeSurface; ratio: number }[] {
  const [insertedLine, deletedLine] = [code.insertedLine, code.deletedLine].map(linearSrgbOf);
  const surfaces = {
    page: linearSrgbOf(code.background),
    block: linearSrgbOf(sidebar),
    insertedLine: insertedLine!,
    insertedWord: over(code.insertedText, insertedLine!),
    deletedLine: deletedLine!,
    deletedWord: over(code.deletedText, deletedLine!),
  } satisfies Record<CodeSurface, unknown>;
  return textRoles.flatMap((role) =>
    (Object.keys(surfaces) as CodeSurface[]).map((on) => ({
      role,
      on,
      ratio: contrastRatio(linearSrgbOf(code[role]), surfaces[on]),
    })),
  );
}

const textWords: Record<string, () => string> = {
  foreground: () => t("contrast.words.text"),
  strong: () => t("contrast.words.strong"),
  "muted-foreground": () => t("contrast.words.secondary"),
  link: () => t("contrast.words.links"),
  destructive: () => t("contrast.words.errors"),
  "needs-you-foreground": () => t("contrast.words.needsYou"),
  "working-foreground": () => t("contrast.words.working"),
  "ready-foreground": () => t("contrast.words.ready"),
};
const surfaceWords: Record<string, () => string> = {
  background: () => t("contrast.surfaces.page"),
  muted: () => t("contrast.surfaces.fill"),
  popover: () => t("contrast.surfaces.menus"),
  sidebar: () => t("contrast.surfaces.sidebar"),
  "needs-you": () => t("contrast.surfaces.itsTag"),
  working: () => t("contrast.surfaces.itsTag"),
  ready: () => t("contrast.surfaces.itsTag"),
  "added-line": () => t("contrast.surfaces.addedLine"),
  "removed-line": () => t("contrast.surfaces.removedLine"),
  "row-red": () => t("contrast.surfaces.redRow"),
  "row-amber": () => t("contrast.surfaces.amberRow"),
  "row-green": () => t("contrast.surfaces.greenRow"),
  highlight: () => t("contrast.surfaces.highlight"),
};
const rowWords: Record<string, () => string> = {
  accent: () => t("contrast.surfaces.rowUnderPointer"),
  chosen: () => t("contrast.surfaces.chosenRow"),
  selected: () => t("contrast.surfaces.selected"),
  chip: () => t("contrast.surfaces.chip"),
  field: () => t("contrast.surfaces.field"),
};
const roleWords: Record<(typeof textRoles)[number], () => string> = {
  foreground: () => t("contrast.words.code"),
  comment: () => t("contrast.words.comments"),
  keyword: () => t("contrast.words.keywords"),
  string: () => t("contrast.words.strings"),
  number: () => t("contrast.words.numbers"),
  function: () => t("contrast.words.functions"),
  type: () => t("contrast.words.types"),
  property: () => t("contrast.words.properties"),
  punctuation: () => t("contrast.words.punctuation"),
  regexp: () => t("contrast.words.patterns"),
  tag: () => t("contrast.words.tags"),
  inserted: () => t("contrast.words.added"),
  deleted: () => t("contrast.words.removed"),
};
const codeSurfaceWords: Record<CodeSurface, () => string> = {
  page: () => t("contrast.surfaces.page"),
  block: () => t("contrast.surfaces.codeBlock"),
  insertedLine: () => t("contrast.surfaces.addedLine"),
  insertedWord: () => t("contrast.surfaces.addedWord"),
  deletedLine: () => t("contrast.surfaces.removedLine"),
  deletedWord: () => t("contrast.surfaces.removedWord"),
};

const toOneDigit = numberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 1 });

export interface HardToRead {
  /** "Secondary text on the sidebar". */
  what: string;
  /** To one digit, rounded down: never one that would pass. */
  ratio: string;
}

/** The pairs of a side that miss AA, in words. A row counts once, wherever it reads worst. */
export function hardToRead(theme: Theme, side: Side): HardToRead[] {
  const { tokens, code } = theme[side];
  const missed = textPairs(new Map(Object.entries(tokens))).filter(({ ratio }) => ratio < readable);
  const direct = new Set(missed.filter(({ row }) => !row).map(({ text, on }) => `${text} ${on}`));
  const words = missed
    .filter(({ text, on, row }) => !row || !direct.has(`${text} ${on}`))
    .map(({ text, on, row, ratio }) => ({
      what: t("contrast.on", {
        words: textWords[text]?.() ?? text,
        surface: row
          ? rowWords[row]!()
          : (surfaceWords[on]?.() ??
            t(tagFills.includes(on) ? "contrast.surfaces.coloredTag" : "contrast.surfaces.mark")),
      }),
      ratio,
    }));
  const inCode = codePairs(tokens["sidebar"]!, code)
    .filter(({ ratio }) => ratio < readable)
    .map(({ role, on, ratio }) => ({
      what: t("contrast.on", { words: roleWords[role](), surface: codeSurfaceWords[on]() }),
      ratio,
    }));
  const lowest = new Map<string, number>();
  for (const { what, ratio } of [...words, ...inCode]) {
    lowest.set(what, Math.min(ratio, lowest.get(what) ?? ratio));
  }
  return [...lowest].map(([what, ratio]) => ({
    what,
    ratio: toOneDigit(Math.floor(ratio * 10) / 10),
  }));
}
