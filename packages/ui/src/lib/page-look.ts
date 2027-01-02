// From a Page's look (docs/adr/0017-a-page-style-is-values-not-css.md) to the tokens that
// what is inside the Page is drawn with, over the Theme's. The person or Claude picks any
// colour: here it gets lighter or darker until every word reads well (WCAG AA) wherever it
// may stand, on both sides of every Theme. page-look.test.ts holds that for all of them.

import type { BoxLook, CardColour, PageDividers, PageStyle, SolidBoxLook } from "@loom/contract";
import {
  linearSrgbOf,
  mix,
  over,
  parseColour,
  readableOn,
  toHex,
  type LinearRgb,
} from "./colour.ts";
import {
  fieldText,
  highlightedText,
  readable,
  rowFills,
  rowSurfaces,
  surfaceText,
  textSurfaces,
} from "./contrast.ts";
import { onButton, pageFonts, paleButton, type Side, type Theme } from "./theme.ts";

type Tokens = Record<string, string>;

/** Tokens that stand for another one: tokens.css works them out for the whole window, not for a part of it. */
export const standFor: Readonly<Record<string, string>> = {
  card: "muted",
  "card-foreground": "foreground",
  secondary: "muted",
  "secondary-foreground": "foreground",
  "popover-foreground": "foreground",
  "sidebar-foreground": "foreground",
  "accent-foreground": "strong",
  "chosen-foreground": "strong",
  ring: "link",
  modified: "needs-you-foreground",
  added: "ready-foreground",
  ok: "ready-foreground",
};

/** How much of the main colour is in the page; what is set on it has a little more. */
const tints = { none: 0, soft: 0.06, strong: 0.12 } as const;
/** The same for a box, whose fill is there to be seen. */
const fills = { none: 0, soft: 0.1, strong: 0.2 } as const;
const onIt = 1.25;
const lines = 2;
/** Where a Theme leaves too little room for a tint, less of it. */
const weaker = [1, 0.66, 0.33, 0] as const;

export interface PageTokens {
  /** What the Page is drawn with where it differs from the Theme. */
  tokens: Tokens;
  /** What a card stands on. Inside one, it is what the page is outside. */
  card: string;
  /** What a heading stands on that has a band. */
  band: string;
  heading: string;
  /** The main colour, where words in it can be read. */
  tone: string;
}

/** The colours of a Page with this look, on one side of a Theme. */
export function pageTokens(look: PageStyle, theme: Theme, side: Side): PageTokens {
  return tinted(tints[look.colour?.tint ?? "none"], look, theme, side);
}

function tinted(tint: number, look: PageStyle, theme: Theme, side: Side): PageTokens {
  const { tokens } = theme[side];
  for (const share of weaker) {
    const found = coloursAt(tint * share, look, tokens, side);
    if (found) return found;
  }
  // The person's own Theme is hard to read by itself: then so is this.
  const [card, band, heading] = [tokens["background"]!, tokens["muted"]!, tokens["strong"]!];
  return { tokens: {}, card, band, heading, tone: heading };
}

/** Null when not all words can be read at this tint. */
function coloursAt(
  tint: number,
  { colour, headings, cards }: PageStyle,
  theirs: Tokens,
  side: Side,
): PageTokens | null {
  const main = colour?.main;
  const toned = (name: string, share: number) => {
    const own = theirs[name]!;
    return !main || share === 0 || parseColour(own).alpha < 1 ? own : mix(own, main, share);
  };
  const surfaces: Tokens = {
    background: toned("background", tint),
    muted: toned("muted", tint * onIt),
    sidebar: toned("sidebar", tint * onIt),
  };
  const page = surfaces["background"]!;
  const raised = side === "light" ? theirs["background"]! : mix(page, theirs["foreground"]!, 0.05);
  const card =
    cards?.fill === "tinted"
      ? mix(page, main ?? theirs["foreground"]!, 0.07)
      : tint > 0
        ? raised
        : page;
  const band = mix(page, main ?? theirs["foreground"]!, side === "light" ? 0.12 : 0.2);

  const all: Tokens = { ...theirs, ...surfaces };
  const solid = (name: string) => linearSrgbOf(all[name]!);
  const pages = [...textSurfaces.filter((name) => all[name]).map(solid), linearSrgbOf(card)];
  const rows = [...rowSurfaces.map(solid), linearSrgbOf(card)];
  const filled = (fill: string) => rows.map((ground) => over(all[fill]!, ground));
  /** Everything that words of this kind may stand on. */
  const groundsOf = (name: string): LinearRgb[] => [
    ...pages,
    ...filled("accent"),
    ...(name === "foreground" ? filled("chip") : []),
    ...(fieldText.includes(name) ? filled("field") : []),
    ...(highlightedText.includes(name) ? [solid("highlight")] : []),
    ...(name === "muted-foreground"
      ? ["added-line", "removed-line"].map(solid)
      : [
          ...filled("chosen"),
          ...filled("selected"),
          ...rowFills.flatMap((fill) => [solid(fill), over(all["accent"]!, solid(fill))]),
        ]),
    ...(name.endsWith("-foreground") && all[name.replace(/-foreground$/, "")]
      ? [solid(name.replace(/-foreground$/, ""))]
      : []),
  ];

  const words: Tokens = {};
  for (const name of surfaceText) {
    const own = name === "link" && main ? main : theirs[name];
    if (own === undefined) continue;
    const found = readableOn(own, groundsOf(name), readable);
    if (!found) return null;
    words[name] = found;
  }
  const tone = words["link"]!;
  const asked = headings?.colour ?? "theme";
  const named = {
    theme: words["strong"]!,
    quiet: words["muted-foreground"]!,
    main: main ?? all["primary"]!,
  };
  const heading = readableOn(
    asked in named ? named[asked as keyof typeof named] : asked,
    [...pages, linearSrgbOf(band)],
    readable,
  );
  if (!heading) return null;

  const button = onButton(tone);
  const drawn: Tokens = {
    ...surfaces,
    ...words,
    border: toned("border", tint * lines),
    input: toned("input", tint * lines),
    "field-line": toned("field-line", tint * lines),
    "field-focus": toned("field-focus", tint * lines),
    ...(main
      ? {
          primary: tone,
          "primary-foreground": button.text,
          "primary-hover": button.hover,
          ...paleButton(tone, page, side),
          "chart-1": tone,
        }
      : {}),
  };
  const tokens = Object.fromEntries(
    Object.entries(drawn).filter(([name, value]) => toHex(value) !== toHex(theirs[name]!)),
  );
  for (const [name, other] of Object.entries(standFor)) {
    if (tokens[other]) tokens[name] = tokens[other];
  }
  return { tokens, card, band, heading, tone };
}

/** The colour that a box asks for. */
const colourOf = (colour: BoxLook["colour"], page: PageStyle, theirs: Tokens): string =>
  colour === "quiet"
    ? toHex(theirs["muted-foreground"]!)
    : colour === "main"
      ? (page.colour?.main ?? toHex(theirs["primary"]!))
      : colour;

/** The colours of a figure that is all of one: that as it was picked, and all words in white or in black. */
export function solidTokens(
  colour: BoxLook["colour"],
  page: PageStyle,
  theme: Theme,
  side: Side,
): { fill: string; words: string; hover: string } {
  const fill = colourOf(colour, page, theme[side].tokens);
  const { text, hover } = onButton(fill);
  return { fill, words: text, hover };
}

export interface BoxTokens extends PageTokens {
  /** Its line: as strong as its colour gets, or paler. */
  edge: string;
  /** Of its words, where they are in its colour. What a View or a button says keeps its own. */
  words: string | null;
}

/** The colours of a box in a Page: it is a Page of its own, with its colour for the main one. */
export function boxTokens(
  { colour, fill, edge, words }: BoxLook,
  page: PageStyle,
  theme: Theme,
  side: Side,
): BoxTokens {
  const theirs = theme[side].tokens;
  const main = colourOf(colour, page, theirs);
  // Without a fill it stands on the Page's, which may be tinted.
  const [tint, own] =
    fill === "none" && page.colour
      ? [tints[page.colour.tint], page.colour.main]
      : [fills[fill], main];
  const look: PageStyle = { ...page, colour: { main: own, tint: "none" } };
  const found = tinted(tint, look, theme, side);
  const all: Tokens = { ...theirs, ...found.tokens };
  const fields = ["background", "muted"].map((name) => all[name]!);
  const grounds = [found.card, found.band, ...fields].map(linearSrgbOf);
  const strong = all["strong"]!;
  const tone = own === main ? found.tone : (readableOn(main, grounds, readable) ?? strong);
  // Code among them is on a fill of its own.
  const chips = grounds.map((ground) => over(all["chip"]!, ground));
  const inTone =
    words === "coloured" ? readableOn(tone, [...grounds, ...chips], readable) : undefined;
  const tokens: Tokens = Object.fromEntries(
    // What only stands for another token goes with that one.
    boxNames.flatMap((name) => {
      const value = all[name] ?? all[standFor[name]!];
      return value === undefined ? [] : [[name, value]];
    }),
  );
  return {
    ...found,
    tokens,
    tone,
    words: inTone ?? null,
    heading: inTone ?? found.heading,
    edge: edge === "side" || edge === "strong" ? tone : mix(all["background"]!, tone, 0.45),
  };
}

/** What a box has of its own; the rest is the Page's in it too. */
const boxNames: readonly string[] = [
  "background",
  "border",
  "input",
  "field-line",
  "field-focus",
  "primary",
  "primary-foreground",
  "primary-hover",
  "primary-pale",
  "primary-pale-foreground",
  "primary-pale-hover",
  "chart-1",
  "sidebar",
  "muted",
  ...surfaceText,
  ...Object.keys(standFor),
];

/** Tokens that only a box has. */
const ownNames = [
  "fill",
  "hover",
  "words",
  "edge-color",
  "edge-width",
  "side-color",
  "side-width",
  "room",
] as const;
const afterwards = ["heading-color", "heading-band", "card-fill"] as const;

/** What tells a box in a Page's text from the others: the name of its look or of the figure, or what it is. */
export type BoxSlot = { look: string } | { figure: string } | "callouts" | "figure";
const slotOf = (slot: BoxSlot): string => {
  if (typeof slot === "string") return slot;
  const [of, name] = "look" in slot ? ["of", slot.look] : ["figure-of", slot.figure];
  return `${of}-${[...name].map((sign) => sign.codePointAt(0)!.toString(36)).join("-")}`;
};

/**
 * What a box is drawn with, for its element: by the look that is set on the Page's (`pageLook`),
 * as it is by then. Without one the box is as what is around it.
 */
export function boxStyle(slot: BoxSlot): Record<`--${string}`, string> {
  const name = slotOf(slot);
  return Object.fromEntries([
    ...[...boxNames, ...afterwards].map((each) => [`--${each}`, `var(--${name}-${each}, inherit)`]),
    // Not those of the box around it.
    ...ownNames.map((each) => [`--box-${each}`, `var(--${name}-${each}, initial)`]),
  ]) as Record<`--${string}`, string>;
}

const edgeWidths = { none: "0px", thin: "1px", strong: "2px", side: "0px" } as const;

/** How the Page looks inside a box of its, for what can't inherit that. */
export function lookInBox(look: PageLook, slot: BoxSlot): PageLook {
  const start = `--${slotOf(slot)}-`;
  const own = Object.entries(look.style)
    .filter(([name]) => name.startsWith(start))
    .map(([name, value]) => [`--${name.slice(start.length)}`, value]);
  return { ...look, style: { ...look.style, ...Object.fromEntries(own) } };
}

/** What everything in a card of this colour is drawn with, on a Page with this look. */
export function cardStyle(
  colour: CardColour,
  page: PageStyle,
  theme: Theme,
  side: Side,
): PageLook["style"] {
  const of = colour === "gray" ? "quiet" : toHex(theme[side].tokens[`icon-${colour}`]!);
  const look: BoxLook = { colour: of, fill: "soft", edge: "none", words: "theme" };
  const { tokens, card, band, heading } = boxTokens(look, page, theme, side);
  return named({ ...tokens, "heading-color": heading, "heading-band": band, "card-fill": card });
}

const named = (values: Tokens): PageLook["style"] =>
  Object.fromEntries(Object.entries(values).map(([name, value]) => [`--${name}`, value]));

/** What a box is drawn with, under the names that `boxStyle` asks for. */
function setBox(
  into: PageLook["style"],
  slot: BoxSlot,
  look: BoxLook,
  ...on: [PageStyle, Theme, Side]
): void {
  const { tokens, card, band, heading, edge, words } = boxTokens(look, ...on);
  const isBare = look.fill === "none" && look.edge === "none";
  const values: Tokens = {
    ...tokens,
    "heading-color": heading,
    "heading-band": band,
    "card-fill": card,
    fill: look.fill === "none" ? "transparent" : tokens["background"]!,
    "edge-color": edge,
    "edge-width": edgeWidths[look.edge],
    "side-width": look.edge === "side" ? "4px" : edgeWidths[look.edge],
    ...(words === null ? {} : { words }),
    room: isBare ? "0px" : "0.75rem",
  };
  // It has no ground of its own then.
  if (look.fill === "none") delete values["background"];
  for (const [name, value] of Object.entries(values)) into[`--${slotOf(slot)}-${name}`] = value;
}

/**
 * What a figure with a look of its own is drawn with. What that leaves open is as the others
 * have it: without a fill it stands on what they stand on, in their words, and without a line it
 * has theirs, which a fill covers.
 */
function setFigure(
  into: PageLook["style"],
  { name, ...look }: SolidBoxLook & { name: string },
  ...[page, theme, side]: [PageStyle, Theme, Side]
): void {
  const { colour, edge } = look;
  const fill = look.fill === "full" ? "none" : look.fill;
  const box = boxTokens({ ...look, fill }, page, theme, side);
  const solid = solidTokens(colour, page, theme, side);
  const values: Tokens = {
    ...(look.fill === "full"
      ? { ...solid, background: solid.fill, "muted-foreground": solid.words }
      : {
          ...(fill === "none" ? {} : { ...box.tokens, fill: box.tokens["background"]! }),
          ...(box.words === null ? {} : { words: box.words }),
        }),
    ...(edge === "thin" || edge === "strong"
      ? {
          "edge-color": box.edge,
          "edge-width": edgeWidths[edge],
          "side-width": edgeWidths[edge],
        }
      : look.fill !== "none" && { "edge-color": "transparent" }),
    ...(edge === "side" && { "side-color": box.edge, "side-width": "4px" }),
  };
  const slot = slotOf({ figure: name });
  for (const [value, is] of Object.entries(values)) into[`--${slot}-${value}`] = is;
}

const letterSizes = { small: 0.9375, normal: 1, large: 1.125 } as const;
const headingSizes = { small: 0.85, normal: 1, large: 1.2 } as const;
const headingWeights = { light: 500, normal: 650, heavy: 800 } as const;
const cardEdges = { none: "0px", thin: "1px", strong: "2px" } as const;
/** In rem: the room in a card, and between two. */
const cardSpacings = {
  tight: { room: 0.75, gap: 0.5 },
  normal: { room: 1.125, gap: 0.875 },
  roomy: { room: 1.625, gap: 1.25 },
} as const;

/** What goes on the element around a Page: page.css draws headings and cards by these. */
export interface PageLook {
  style: Record<`--${string}`, string>;
  "data-look": "";
  "data-heading-mark"?: "line" | "band";
  "data-cards"?: string;
  "data-tables"?: "";
}

/** Undefined for a Page that looks as the Theme has it. */
export function pageLook(
  { cover: _drawnByItself, ...look }: PageStyle,
  theme: Theme,
  side: Side,
): PageLook | undefined {
  if (!Object.values(look).some(Boolean)) return undefined;
  const { letters, headings, cards, callouts, dividers, tables, figures, looks = [] } = look;
  const { tokens, card, band, heading } = pageTokens(look, theme, side);
  /** Words of a colour that is asked for, on all that they may stand on. */
  const wordsIn = (asked: string, ground?: string) => {
    const [as, all] = [
      { ...look, headings: undefined },
      { ...theme[side].tokens, ...tokens },
    ];
    if (asked === "theme") return all["strong"]!;
    const box = { colour: asked, fill: "none", edge: "none", words: "theme" } as BoxLook;
    const { tone } = boxTokens(box, as as PageStyle, theme, side);
    return ground ? (readableOn(tone, [linearSrgbOf(ground)], readable) ?? all["strong"]!) : tone;
  };
  const style: PageLook["style"] = {};
  Object.assign(style, named(tokens));
  if (letters && letters.font !== "theme") style["--page-font"] = pageFonts[letters.font];
  if (letters && letters.size !== "normal") {
    style["--text-document"] = `calc(1rem * var(--text-scale) * ${letterSizes[letters.size]})`;
  }
  if (headings) {
    style["--heading-color"] = heading;
    style["--heading-band"] = band;
    style["--heading-size"] = String(headingSizes[headings.size]);
    style["--heading-weight"] = String(headingWeights[headings.weight]);
  }
  if (cards) {
    const { room, gap } = cardSpacings[cards.spacing];
    style["--card-fill"] = card;
    style["--card-edge"] = cardEdges[cards.edge];
    style["--card-corners"] = `${cards.corners}px`;
    style["--card-room"] = `${room}rem`;
    style["--card-gap"] = `${gap}rem`;
  }
  if (figures?.cards) style["--card-fill"] = card;
  for (const { name, ...box } of looks) setBox(style, { look: name }, box, look, theme, side);
  if (callouts) setBox(style, "callouts", callouts, look, theme, side);
  if (dividers) Object.assign(style, ruleStyle(dividers, wordsIn));
  if (tables) {
    const { colour: asked, fill, line } = tables;
    const names = { colour: asked === "theme" ? "quiet" : asked, fill } as BoxLook;
    const ground = boxTokens(names, look, theme, side).tokens["background"]!;
    const tone = wordsIn(asked, ground);
    style["--names-fill"] = fill === "none" ? "transparent" : ground;
    style["--names-color"] = tone;
    style["--names-line"] =
      line === "none" ? "1px solid var(--border)" : `${line === "thin" ? 1 : 2}px solid ${tone}`;
  }
  if (figures) {
    if (figures.colour !== "theme") style["--figure-color"] = wordsIn(figures.colour);
    if (figures.standsOut !== null) {
      const colour = figures.colour === "theme" ? "main" : figures.colour;
      const box = { colour, fill: "strong", edge: "none", words: "coloured" } as const;
      setBox(style, "figure", box, look, theme, side);
    }
    for (const each of figures.each ?? []) setFigure(style, each, look, theme, side);
  }
  return {
    style,
    "data-look": "",
    ...(headings && headings.mark !== "none" ? { "data-heading-mark": headings.mark } : {}),
    ...(cards ? { "data-cards": cards.on.join(" ") } : {}),
    ...(tables ? { "data-tables": "" } : {}),
  };
}

/** A divider is a picture of its line, in the middle of the height that a click finds. */
function ruleStyle(
  { colour, line }: PageDividers,
  wordsIn: (asked: string) => string,
): PageLook["style"] {
  const is = colour === "theme" ? "var(--input)" : wordsIn(colour);
  const drawn = {
    thin: [`linear-gradient(${is}, ${is})`, "100% 1px"],
    thick: [`linear-gradient(${is}, ${is})`, "100% 3px"],
    dashed: [`linear-gradient(90deg, ${is} 60%, transparent 60%)`, "0.75rem 2px"],
    dotted: [`radial-gradient(circle, ${is} 1.5px, transparent 2px)`, "0.625rem 4px"],
  } as const;
  const [image, size] = drawn[line];
  return { "--rule-image": image, "--rule-size": size };
}
