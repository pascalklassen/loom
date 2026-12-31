// From a Page's look (docs/adr/0017-a-page-style-is-values-not-css.md) to the tokens that
// what is inside the Page is drawn with, over the Theme's. The person or Claude picks any
// colour: here it gets lighter or darker until every word reads well (WCAG AA) wherever it
// may stand, on both sides of every Theme. page-look.test.ts holds that for all of them.

import type { PageStyle } from "@loom/contract";
import {
  linearSrgbOf,
  mix,
  over,
  parseColour,
  readableOn,
  toHex,
  type LinearRgb,
} from "./colour.ts";
import { readable, rowFills, rowSurfaces, surfaceText, textSurfaces } from "./contrast.ts";
import { onButton, pageFonts, type Side, type Theme } from "./theme.ts";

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
}

/** The colours of a Page with this look, on one side of a Theme. */
export function pageTokens(look: PageStyle, theme: Theme, side: Side): PageTokens {
  const { tokens } = theme[side];
  for (const share of weaker) {
    const found = coloursAt(tints[look.colour?.tint ?? "none"] * share, look, tokens, side);
    if (found) return found;
  }
  // The person's own Theme is hard to read by itself: then so is this.
  const [card, band, heading] = [tokens["background"]!, tokens["muted"]!, tokens["strong"]!];
  return { tokens: {}, card, band, heading };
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
    ...(name === "muted-foreground"
      ? ["added-line", "removed-line"].map(solid)
      : [
          ...filled("chosen"),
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
    ...(main
      ? {
          primary: tone,
          "primary-foreground": button.text,
          "primary-hover": button.hover,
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
  return { tokens, card, band, heading };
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
}

/** Undefined for a Page that looks as the Theme has it. */
export function pageLook(
  { cover: _drawnByItself, ...look }: PageStyle,
  theme: Theme,
  side: Side,
): PageLook | undefined {
  const { colour, letters, headings, cards } = look;
  if (!colour && !letters && !headings && !cards) return undefined;
  const { tokens, card, band, heading } = pageTokens(look, theme, side);
  const style: PageLook["style"] = {};
  for (const [name, value] of Object.entries(tokens)) style[`--${name}`] = value;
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
  return {
    style,
    "data-look": "",
    ...(headings && headings.mark !== "none" ? { "data-heading-mark": headings.mark } : {}),
    ...(cards ? { "data-cards": cards.on.join(" ") } : {}),
  };
}
