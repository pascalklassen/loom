// From a Page's look (docs/adr/0017-a-page-style-is-values-not-css.md) to the tokens that
// what is inside the Page is drawn with, over the Theme's. The person or Claude picks any
// colour: here it gets lighter or darker until every word reads well (WCAG AA) wherever it
// may stand, on both sides of every Theme. page-look.test.ts holds that for all of them.

import type {
  BoxLook,
  CardColour,
  FigureLook,
  PageButtons,
  PageCharts,
  PageDividers,
  PageStyle,
  PageTables,
  PageTitleLook,
} from "@loom/contract";
import {
  contrastRatio,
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
import { fullColours, fullGround, hoverOf, type FullGround } from "./full-fill.ts";
import { loomTheme, onButton, pageFonts, paleButton, type Side, type Theme } from "./theme.ts";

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
const fills = { none: 0, soft: 0.1, strong: 0.2, full: 1 } as const;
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

const surfacesOf = (all: Tokens): LinearRgb[] =>
  textSurfaces.filter((name) => all[name]).map((name) => linearSrgbOf(all[name]!));

/**
 * The words of all kinds as they can be read on these surfaces and on `more`, links in the main
 * colour. Null when not all can.
 */
function wordsOn(all: Tokens, more: readonly LinearRgb[], main?: string): Tokens | null {
  const solid = (name: string) => linearSrgbOf(all[name]!);
  const pages = [...surfacesOf(all), ...more];
  const rows = [...rowSurfaces.map(solid), ...more];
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
    const own = name === "link" && main ? main : all[name];
    if (own === undefined) continue;
    const found = readableOn(own, groundsOf(name), readable);
    if (!found) return null;
    words[name] = found;
  }
  return words;
}

/** Null when not all words can be read at this tint. */
function coloursAt(
  tint: number,
  { colour, headings, cards, charts }: PageStyle,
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
  const words = wordsOn(all, [linearSrgbOf(card)], main);
  if (!words) return null;
  const tone = words["link"]!;
  const asked = headings?.colour ?? "theme";
  const named = {
    theme: words["strong"]!,
    quiet: words["muted-foreground"]!,
    main: main ?? all["primary"]!,
  };
  const heading = readableOn(
    asked in named ? named[asked as keyof typeof named] : asked,
    [...surfacesOf(all), linearSrgbOf(card), linearSrgbOf(band)],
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
    ...(charts ? chartTokens(charts, [...surfacesOf(all), linearSrgbOf(card)]) : {}),
  };
  const tokens = Object.fromEntries(
    Object.entries(drawn).filter(([name, value]) => toHex(value) !== toHex(theirs[name]!)),
  );
  for (const [name, other] of Object.entries(standFor)) {
    if (tokens[other]) tokens[name] = tokens[other];
  }
  return { tokens, card, band, heading, tone };
}

/** What marks and signs need to be seen, which is less than words do. */
const seen = 3;
const chartTokens = ({ colours }: PageCharts, grounds: readonly LinearRgb[]): Tokens =>
  Object.fromEntries(
    colours.map((colour, at) => [`chart-${at + 1}`, readableOn(colour, grounds, seen) ?? colour]),
  );

/** From here on a fill is set off from what it lies on by itself. */
const setOff = 1.35;
/** The buttons of a Page or in a box, whose colours are these and whose main one is `main`. */
function buttonTokens(
  { colour, kind, corners }: PageButtons,
  main: string,
  all: Tokens,
  ...[grounds, side]: [readonly string[], Side]
): Tokens {
  const own =
    colour === "main" ? main : colour === "quiet" ? toHex(all["muted-foreground"]!) : colour;
  const page = all["background"]!;
  const values = (): Tokens => {
    if (kind === "solid") {
      const ground = fullGround([own]);
      const [fill, on] = [ground.stops[0]!, ground.ink];
      const isSetOff = grounds.every(
        (each) => contrastRatio(linearSrgbOf(fill), linearSrgbOf(each)) >= setOff,
      );
      const line = isSetOff ? "transparent" : mix(fill, on, 0.3);
      return { fill, words: on, hover: hoverOf(ground), line };
    }
    if (kind === "soft") {
      const pale = paleButton(own, page, side);
      const [fill, words] = [pale["primary-pale"]!, pale["primary-pale-foreground"]!];
      const darker = pale["primary-pale-hover"]!;
      // Between light and dark the words are white or black, and it moves away from them.
      const isRead = contrastRatio(linearSrgbOf(words), linearSrgbOf(darker)) >= readable;
      const hover = isRead
        ? darker
        : mix(fill, toHex(words) === "#ffffff" ? "#000000" : "#ffffff", 0.12);
      return { fill, words, hover, line: "transparent" };
    }
    const words = wordsOn(all, grounds.map(linearSrgbOf), own)?.["link"] ?? all["strong"]!;
    const line = kind === "outlined" ? words : "transparent";
    return { fill: "transparent", words, hover: all["accent"]!, line };
  };
  return Object.fromEntries([
    ...Object.entries(values()).map(([name, value]) => [`button-${name}`, value]),
    ...(corners === undefined ? [] : [["button-corners", `${corners}px`]]),
  ]) as Tokens;
}

/** The colour that a box asks for. */
const colourOf = (colour: string, page: PageStyle, theirs: Tokens): string =>
  colour === "quiet"
    ? toHex(theirs["muted-foreground"]!)
    : colour === "main"
      ? (page.colour?.main ?? toHex(theirs["primary"]!))
      : colour;

/** The colours of a figure that is all of one, and its words, in white or in black. */
export function solidTokens(
  colour: BoxLook["colour"],
  page: PageStyle,
  theme: Theme,
  side: Side,
): { fill: string; words: string; hover: string } {
  const ground = fullGround([colourOf(colour, page, theme[side].tokens)]);
  return { fill: ground.stops[0]!, words: ground.ink, hover: hoverOf(ground) };
}

/** Whether a box is all of a colour, or of several. */
const isFull = ({ fill, gradient }: BoxLook): boolean => fill === "full" || Boolean(gradient);
/** Whether nothing lies behind its words but what is around it. */
const isOpen = (look: BoxLook): boolean => look.fill === "none" && !isFull(look);
/** Whether a Page has such a box, in which another side of the Theme shows. */
const hasFull = ({ callouts, looks = [] }: PageStyle): boolean =>
  [...looks, ...(callouts ? [callouts] : [])].some(isFull);

export interface BoxTokens extends PageTokens {
  /** Its line: as strong as its colour gets, or paler. */
  edge: string;
  /** Of its words, where they are in its colour. What a View or a button says keeps its own. */
  words: string | null;
  /** All that words in it may be set on. */
  grounds: string[];
  /** The side of the Theme it is drawn by. */
  side: Side;
  /** What it is filled with, where that is all of a colour. */
  full: FullGround | null;
}

/** The colours of a box in a Page: it is a Page of its own, with its colour for the main one. */
export function boxTokens(look: BoxLook, around: PageStyle, theme: Theme, side: Side): BoxTokens {
  const charts = look.charts ?? around.charts;
  const page = { ...around, charts };
  const main = colourOf(look.colour, page, theme[side].tokens);
  if (isFull(look)) {
    const picked = look.gradient?.colours ?? [main];
    const { tokens, grounds, card, band, ground } = fullColours(picked, main, theme, wordsOn);
    const asked = page.headings?.colour ?? "theme";
    const own = { theme: tokens["strong"]!, quiet: tokens["muted-foreground"]!, main };
    const heading = readableOn(
      asked in own ? own[asked as keyof typeof own] : asked,
      [...grounds, band].map(linearSrgbOf),
      readable,
    );
    return inBox(look, {
      found: {
        tokens: {
          ...tokens,
          ...(charts ? chartTokens(charts, [...grounds, card].map(linearSrgbOf)) : {}),
        },
        card,
        band,
        heading: heading ?? ground.ink,
        tone: tokens["link"]!,
      },
      main,
      isMain: true,
      theirs: theme[ground.side].tokens,
      grounds,
      side: ground.side,
      full: ground,
      names: allNames,
    });
  }
  // Without a fill it stands on the Page's, which may be tinted.
  const [tint, own] =
    look.fill === "none" && page.colour
      ? [tints[page.colour.tint], page.colour.main]
      : [fills[look.fill], main];
  const found = tinted(tint, { ...page, colour: { main: own, tint: "none" } }, theme, side);
  const theirs = theme[side].tokens;
  const all: Tokens = { ...theirs, ...found.tokens };
  return inBox(look, {
    found,
    main,
    isMain: own === main,
    theirs,
    grounds: [found.card, all["background"]!],
    side,
    full: null,
    // Inside one that is drawn by the other side all of them may be others.
    names: hasFull(page) ? allNames : boxNames,
  });
}

/** What is asked for of a box, in the colours that were found for what stands in it. */
function inBox(
  { edge, words }: BoxLook,
  {
    found,
    main,
    isMain,
    theirs,
    names,
    ...on
  }: Pick<BoxTokens, "grounds" | "side" | "full"> & {
    found: PageTokens;
    /** The colour that was asked for, and whether the box was worked out by it. */
    main: string;
    isMain: boolean;
    theirs: Tokens;
    names: readonly string[];
  },
): BoxTokens {
  const all: Tokens = { ...theirs, ...found.tokens };
  const grounds = [...on.grounds, found.card, found.band, all["muted"]!].map(linearSrgbOf);
  const tone = isMain ? found.tone : (readableOn(main, grounds, readable) ?? all["strong"]!);
  // Code among them is on a fill of its own.
  const chips = grounds.map((ground) => over(all["chip"]!, ground));
  const inTone =
    words === "coloured" ? readableOn(tone, [...grounds, ...chips], readable) : undefined;
  const tokens: Tokens = Object.fromEntries(
    // What only stands for another token goes with that one.
    names.flatMap((name) => {
      const value = all[name] ?? all[standFor[name]!];
      return value === undefined ? [] : [[name, value]];
    }),
  );
  return {
    ...found,
    ...on,
    tokens,
    tone,
    words: inTone ?? null,
    heading: inTone ?? found.heading,
    edge: edge === "none" || edge === "thin" ? mix(all["background"]!, tone, 0.45) : tone,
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
  "chart-2",
  "chart-3",
  "chart-4",
  "sidebar",
  "muted",
  ...surfaceText,
  ...Object.keys(standFor),
];

/** Every colour there is, for a box that is drawn by the other side of the Theme. */
const allNames: readonly string[] = [
  ...new Set([
    ...boxNames,
    ...Object.entries(loomTheme.light.tokens)
      .filter(([name, value]) => /^(?:#|rgb|oklch)/.test(value) && !name.startsWith("qr"))
      .map(([name]) => name),
  ]),
];
/** Those that what stands in an open box takes its colour from. */
const toneNames = [
  "link",
  "ring",
  "primary",
  "primary-foreground",
  "primary-hover",
  "primary-pale",
  "primary-pale-foreground",
  "primary-pale-hover",
  "chart-1",
  "chart-2",
  "chart-3",
  "chart-4",
] as const;

/** Tokens that only a box has. */
const ownNames = [
  "fill",
  "image",
  "hover",
  "words",
  "ink",
  "edge-color",
  "edge-style",
  "edge-width",
  "side-color",
  "side-width",
  "top-width",
  "bottom-width",
  "corners",
  "shadow",
  "room",
  "room-beside",
  "rule-image",
  "rule-size",
  "font",
  "weight",
  "size",
  "line-height",
  "room-in-line",
] as const;
/** What else is another in a box, and goes on in all that stands there. */
const afterwards = [
  "heading-color",
  "heading-band",
  "heading-size",
  "heading-weight",
  "heading-font",
  "heading-align",
  "card-fill",
  "page-font",
  "page-weight",
  "page-align",
  "callout-grow",
  "button-fill",
  "button-words",
  "button-hover",
  "button-line",
  "button-corners",
  "page-scheme",
  "text-document",
  "text-document--line-height",
  "within-room",
  "within-edge",
  "within-fill",
  "within-ground",
] as const;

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
    ...[...allNames, ...afterwards].map((each) => [`--${each}`, `var(--${name}-${each}, inherit)`]),
    // Not those of the box around it.
    ...ownNames.map((each) => [`--box-${each}`, `var(--${name}-${each}, initial)`]),
  ]) as Record<`--${string}`, string>;
}

/** The same for one that isn't to be drawn, as another around it already is. */
export const noBoxStyle = (slot: BoxSlot): Record<`--${string}`, string> =>
  Object.fromEntries(
    [...allNames, ...afterwards, ...ownNames].map((each) => [
      `--${slotOf(slot)}-${each}`,
      "initial",
    ]),
  ) as Record<`--${string}`, string>;

/** The name by which a style sheet finds a box with this look (`insideRules`). */
export const boxName = (slot: BoxSlot): string => slotOf(slot);

/** How the Page looks inside a box of its, for what can't inherit that. */
export function lookInBox(look: PageLook, slot: BoxSlot): PageLook {
  const start = `--${slotOf(slot)}-`;
  const own = Object.entries(look.style)
    .filter(([name]) => name.startsWith(start))
    .map(([name, value]) => [`--${name.slice(start.length)}`, value]);
  const inside = look.inside?.[slotOf(slot)];
  return { ...look, style: { ...look.style, ...Object.fromEntries(own), ...inside } };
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
  const box = boxTokens(look, page, theme, side);
  const { tokens, card, band, heading } = box;
  return {
    ...named({ ...tokens, "heading-color": heading, "heading-band": band, "card-fill": card }),
    ...named(buttonsIn(look, page, box, theme, side)),
    ...(hasFull(page) ? { "--page-scheme": side, ...openIn(box, page, theme, side) } : {}),
  };
}

const named = (values: Tokens): PageLook["style"] =>
  Object.fromEntries(Object.entries(values).map(([name, value]) => [`--${name}`, value]));

const edgeWidths = {
  none: "0px",
  thin: "1px",
  strong: "2px",
  dashed: "2px",
  dotted: "2px",
  side: "0px",
  top: "0px",
  bottom: "0px",
} as const;
const boxRooms = { tight: 0.5, normal: 0.75, roomy: 1.375 } as const;
const boxShadows = {
  none: "none",
  soft: "0 1px 2px rgb(0 0 0 / 8%), 0 4px 16px rgb(0 0 0 / 10%)",
  strong: "0 2px 4px rgb(0 0 0 / 12%), 0 12px 36px rgb(0 0 0 / 24%)",
} as const;
/** Of the words in a box, by those around it; lines are closer together the larger their words are. */
const wordSizes = { small: 0.875, normal: 1, large: 1.25, larger: 1.75, huge: 2.75 } as const;
const lineHeights = { small: 1.5, normal: null, large: 1.45, larger: 1.3, huge: 1.15 } as const;
const wordWeights = { light: 350, normal: 400, heavy: 700 } as const;

/** What a box is drawn with, under the names that `boxStyle` asks for. */
function setBox(
  into: PageLook["style"],
  slot: BoxSlot,
  look: BoxLook,
  ...[page, theme, side]: [PageStyle, Theme, Side]
): BoxTokens {
  const box = boxTokens(look, page, theme, side);
  const { tokens, card, band, heading, edge, words } = box;
  const values: Tokens = {
    ...tokens,
    "heading-color": heading,
    "heading-band": band,
    "card-fill": card,
    fill: isOpen(look) ? "transparent" : (box.full?.stops[0] ?? tokens["background"]!),
    "edge-color": edge,
    ink: tokens["foreground"]!,
    // A card in it would be a box in a box.
    "within-room": "0px",
    "within-edge": "0px",
    "within-fill": "transparent",
    "within-ground": tokens["background"]!,
    ...(words === null ? {} : { words }),
    ...(hasFull(page) ? { "page-scheme": box.side } : {}),
    ...shapeOf(look, box),
    ...lettersOf(look, page, theme, side),
    ...buttonsIn(look, page, box, theme, side),
  };
  // It has no ground of its own then, and what isn't of its colour is as around it.
  if (isOpen(look)) {
    for (const name of allNames) {
      if (!toneNames.some((tone) => tone === name)) delete values[name];
    }
    for (const name of Object.keys(values)) {
      if (/^(?:ink|page-scheme|within-.*)$/.test(name)) delete values[name];
    }
  }
  for (const [name, value] of Object.entries(values)) into[`--${slotOf(slot)}-${name}`] = value;
  return box;
}

/** The buttons of the look, or of the Page, in the colours of a box. */
function buttonsIn(
  look: BoxLook,
  page: PageStyle,
  around: BoxTokens,
  ...[theme, side]: [Theme, Side]
): Tokens {
  const buttons = look.buttons ?? page.buttons;
  if (!buttons) return {};
  const main = colourOf(look.colour, page, theme[side].tokens);
  const all = { ...theme[around.side].tokens, ...around.tokens };
  return buttonTokens(buttons, main, all, [...around.grounds, around.card], around.side);
}

/** The lines, the corners and the room of a box. */
function shapeOf(look: BoxLook, { edge: colour, full }: BoxTokens): Tokens {
  const { edge, gradient, corners, shadow, spacing } = look;
  const isLine = edge === "top" || edge === "bottom";
  const isBare = isOpen(look) && edge === "none";
  const width = edgeWidths[edge];
  const room = isBare && !spacing ? 0 : boxRooms[spacing ?? "normal"];
  const image = gradient && full ? gradientOf(full.stops, gradient.angle) : undefined;
  return {
    ...(image ? { image } : {}),
    "edge-width": width,
    "side-width": edge === "side" ? "4px" : width,
    "top-width": edge === "top" ? "2px" : width,
    "bottom-width": edge === "bottom" ? "2px" : width,
    ...(edge === "dashed" || edge === "dotted" ? { "edge-style": edge } : {}),
    ...(corners === undefined ? {} : { corners: `${corners}px` }),
    // A line over words alone would bend at its ends.
    ...(isOpen(look) && isLine ? { corners: "0px" } : {}),
    ...(shadow ? { shadow: boxShadows[shadow] } : {}),
    room: `${room}rem`,
    "room-beside": isOpen(look) && (isLine || isBare) ? "0px" : `${(room * 4) / 3}rem`,
    "room-in-line": isBare || (isOpen(look) && isLine) ? "0px" : "0.35em",
    ...ruleOf(look, colour, image),
  };
}

const gradientOf = (stops: readonly string[], angle: number): string =>
  `linear-gradient(${angle}deg, ${stops.join(", ")})`;

/** How a divider looks that is all there is in a box. */
function ruleOf({ edge, fill }: BoxLook, colour: string, image: string | undefined): Tokens {
  const line =
    edge === "dashed" || edge === "dotted"
      ? edge
      : edge === "strong" || image || fill === "full"
        ? "thick"
        : "thin";
  const [drawn, size] = rulePicture(line, colour);
  return { "rule-image": line === "thick" && image ? image : drawn, "rule-size": size };
}

/** How the words in a box differ from those around it. */
function lettersOf(
  { font, size, weight, align }: BoxLook,
  { letters, headings }: PageStyle,
  ...on: [Theme, Side]
): Tokens {
  const own = font && fontOf(font, ...on);
  const larger = size && wordSizes[size];
  const lineHeight = size && lineHeights[size];
  return {
    ...(own ? { font: own, "page-font": own, "heading-font": own } : {}),
    ...(weight
      ? {
          weight: String(wordWeights[weight]),
          "page-weight": String(wordWeights[weight]),
          "heading-weight": String(headingWeights[weight]),
        }
      : {}),
    ...(align
      ? {
          "page-align": align,
          "heading-align": align,
          "callout-grow": align === "start" ? "1" : "0",
        }
      : {}),
    ...(larger
      ? {
          size: String(larger),
          "text-document": textSize(larger * letterSizes[letters?.size ?? "normal"]),
          "heading-size": String(headingSizes[size] * (headings ? headingSizes[headings.size] : 1)),
        }
      : {}),
    ...(lineHeight
      ? { "line-height": String(lineHeight), "text-document--line-height": String(lineHeight) }
      : {}),
  };
}

const textSize = (by: number): string => `calc(1rem * var(--text-scale) * ${by})`;

/**
 * What a Page with a full box sets anew in a box that has a ground: an open one in there, and
 * what the Page's own style says of tables, dividers and figures, were made for the Page's.
 */
function openIn(
  around: BoxTokens,
  page: PageStyle,
  ...[theme, side]: [Theme, Side]
): PageLook["style"] {
  const { callouts, dividers, tables, figures, looks = [] } = page;
  const grounds = [...around.grounds, around.card, around.band, around.tokens["muted"]!].map(
    linearSrgbOf,
  );
  const strong = around.tokens["strong"]!;
  const toned = (asked: string, ground?: string) =>
    asked === "theme"
      ? strong
      : (readableOn(
          colourOf(asked, page, theme[side].tokens),
          ground ? [linearSrgbOf(ground)] : grounds,
          readable,
        ) ?? strong);
  const into: PageLook["style"] = {};
  const set = (slot: BoxSlot, look: BoxLook) => {
    if (!isOpen(look)) return;
    const tone = toned(look.colour);
    const isSaid = look.words === "coloured";
    const values: Tokens = {
      ...Object.fromEntries(toneNames.map((name) => [name, around.tokens[name]!])),
      "heading-color": isSaid ? tone : around.heading,
      "heading-band": around.band,
      "card-fill": around.card,
      "edge-color": look.edge === "thin" ? mix(around.grounds[0]!, tone, 0.45) : tone,
      ...(isSaid ? { words: tone } : {}),
      ...ruleOf(look, tone, undefined),
      ...(look.charts ? chartTokens(look.charts, grounds) : {}),
      ...buttonsIn(look, page, around, theme, side),
    };
    for (const [name, value] of Object.entries(values)) into[`--${slotOf(slot)}-${name}`] = value;
  };
  for (const { name, ...look } of looks) set({ look: name }, look);
  if (callouts) set("callouts", callouts);
  if (dividers) Object.assign(into, ruleStyle(dividers, toned));
  if (tables) Object.assign(into, tableStyle(tables, toned, page, theme, around.side));
  if (figures && figures.colour !== "theme") into["--figure-color"] = toned(figures.colour);
  for (const { name, colour, fill, words } of figures?.each ?? []) {
    if (fill !== "none" || words !== "coloured") continue;
    into[`--${slotOf({ figure: name })}-words`] = toned(colour);
  }
  return into;
}

/**
 * What a figure with a look of its own is drawn with. What that leaves open is as the others
 * have it: without a fill it stands on what they stand on, in their words, and without a line it
 * has theirs, which a fill covers.
 */
function setFigure(
  into: PageLook["style"],
  { name, ...look }: FigureLook & { name: string },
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
const headingSizes = { small: 0.85, normal: 1, large: 1.2, larger: 1.6, huge: 2.2 } as const;
const titleSizes = { small: 0.75, normal: 1, large: 1.3, larger: 1.7, huge: 2.4 } as const;
const titleWeights = { light: 400, normal: 700, heavy: 850 } as const;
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
  "data-look": string;
  "data-heading-mark"?: "line" | "band";
  "data-cards"?: string;
  "data-tables"?: string;
  "data-buttons"?: "";
  /** What each box sets for those in it, by its name: no attribute, but for `insideRules`. */
  inside?: Record<string, PageLook["style"]>;
}

/**
 * The rules for what stands in the boxes of the Page whose element has `id` as its
 * `data-look`. A box goes by its own name alone, so only a style sheet can say how one looks
 * in another.
 */
export const insideRules = (inside: NonNullable<PageLook["inside"]>, id: string): string =>
  Object.entries(inside)
    .map(
      ([name, style]) =>
        `[data-look="${id}"] [data-box="${name}"]{${Object.entries(style)
          .map(([each, value]) => `${each}:${value}`)
          .join(";")}}`,
    )
    .join("\n");

/** Undefined for a Page that looks as the Theme has it. */
export function pageLook(
  { cover: _drawnByItself, ...look }: PageStyle,
  theme: Theme,
  side: Side,
): PageLook | undefined {
  if (!Object.values(look).some(Boolean)) return undefined;
  const { letters, pageTitle, headings, cards, callouts } = look;
  const { dividers, tables, figures, buttons, looks = [] } = look;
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
    style["--text-document"] = textSize(letterSizes[letters.size]);
  }
  if (pageTitle) Object.assign(style, titleStyle(pageTitle, wordsIn, theme, side));
  if (headings) {
    style["--heading-color"] = heading;
    style["--heading-band"] = band;
    style["--heading-size"] = String(headingSizes[headings.size]);
    style["--heading-weight"] = String(headingWeights[headings.weight]);
    if (headings.font) style["--heading-font"] = fontOf(headings.font, theme, side);
    if (headings.align) style["--heading-align"] = headings.align;
  }
  if (cards) {
    const { room, gap } = cardSpacings[cards.spacing];
    style["--card-fill"] = card;
    style["--card-edge"] = cardEdges[cards.edge];
    style["--card-corners"] = `${cards.corners}px`;
    style["--card-room"] = `${room}rem`;
    style["--card-gap"] = `${gap}rem`;
    if (cards.shadow) style["--card-shadow"] = boxShadows[cards.shadow];
  }
  if (figures?.cards) style["--card-fill"] = card;
  const inside: Record<string, PageLook["style"]> = {};
  const boxes: [BoxSlot, BoxLook][] = looks.map(({ name, ...box }) => [{ look: name }, box]);
  if (callouts) boxes.push(["callouts", callouts]);
  for (const [slot, each] of boxes) {
    const box = setBox(style, slot, each, look, theme, side);
    if (!hasFull(look) || isOpen(each)) continue;
    inside[slotOf(slot)] = openIn(box, look, theme, side);
  }
  if (dividers) Object.assign(style, ruleStyle(dividers, wordsIn));
  if (tables) Object.assign(style, tableStyle(tables, wordsIn, look, theme, side));
  if (buttons) {
    const all = { ...theme[side].tokens, ...tokens };
    const main = colourOf("main", look, theme[side].tokens);
    Object.assign(style, named(buttonTokens(buttons, main, all, [all["background"]!, card], side)));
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
    ...(tables ? { "data-tables": tableMarks(tables) } : {}),
    ...([look, callouts, ...looks].some((each) => each?.buttons) ? { "data-buttons": "" } : {}),
    ...(Object.values(inside).some((each) => Object.keys(each).length > 0) ? { inside } : {}),
  };
}

const fontOf = (font: keyof typeof pageFonts | "theme", theme: Theme, side: Side): string =>
  font === "theme" ? theme[side].tokens["page-font"]! : pageFonts[font];

type WordsIn = (asked: string, ground?: string) => string;

function titleStyle(
  { colour, size, weight, font, align }: PageTitleLook,
  wordsIn: WordsIn,
  ...on: [Theme, Side]
): PageLook["style"] {
  return {
    "--title-color": wordsIn(colour),
    "--title-size": String(titleSizes[size]),
    "--title-weight": String(titleWeights[weight]),
    ...(font ? { "--title-font": fontOf(font, ...on) } : {}),
    ...(align ? { "--title-align": align } : {}),
  };
}

/** What page.css draws of tables, in words: each is there or not. */
const tableMarks = ({ fill, rows, stripes, databases }: PageTables): string =>
  [fill !== "none" && "filled", rows && "rows", stripes && "stripes", databases && "databases"]
    .filter(Boolean)
    .join(" ");

/** Tables: the names over their columns, and the lines between their rows. */
function tableStyle(
  { colour: asked, fill, line, rows }: PageTables,
  wordsIn: WordsIn,
  ...on: [PageStyle, Theme, Side]
): PageLook["style"] {
  const colour = asked === "theme" ? "quiet" : asked;
  const { tokens, full } = boxTokens({ colour, fill, edge: "none", words: "theme" }, ...on);
  const tone = full
    ? tokens["strong"]!
    : wordsIn(asked, fill === "none" ? undefined : tokens["background"]!);
  return {
    "--names-fill": fill === "none" ? "transparent" : tokens["background"]!,
    "--names-color": tone,
    "--names-line":
      line === "none" ? "1px solid var(--border)" : `${line === "thin" ? 1 : 2}px solid ${tone}`,
    ...(rows ? { "--rows-line": edgeWidths[rows] } : {}),
  };
}

/** A divider is a picture of its line, in the middle of the height that a click finds. */
function ruleStyle({ colour, line }: PageDividers, wordsIn: WordsIn): PageLook["style"] {
  const [image, size] = rulePicture(line, colour === "theme" ? "var(--input)" : wordsIn(colour));
  return { "--rule-image": image, "--rule-size": size };
}

const rulePicture = (line: PageDividers["line"], is: string): readonly [string, string] =>
  (
    {
      thin: [`linear-gradient(${is}, ${is})`, "100% 1px"],
      thick: [`linear-gradient(${is}, ${is})`, "100% 3px"],
      dashed: [`linear-gradient(90deg, ${is} 60%, transparent 60%)`, "0.75rem 2px"],
      dotted: [`radial-gradient(circle, ${is} 1.5px, transparent 2px)`, "0.625rem 4px"],
    } as const
  )[line];
