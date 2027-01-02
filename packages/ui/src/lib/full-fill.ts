// A box that is all of a colour, or of several that run into each other, whatever that colour
// is. Most are too dark for the words of a light Theme, or too light for those of a dark one, so
// the box is drawn by the side of the Theme whose words are made for such a ground: tags, rows
// and code in it have the fills of that side too. What is set on the ground itself, such as what
// is under the pointer, is mixed from it. A box of a figure, which holds only words, has the same.

import {
  contrastRatio,
  linearSrgbOf,
  mix,
  readableOn,
  translucent,
  type LinearRgb,
} from "./colour.ts";
import { readable } from "./contrast.ts";
import { onButton, paleButton, type Side, type Theme } from "./theme.ts";

const [white, black] = ["#ffffff", "#000000"] as const;
/** From here on white is what reads best on a colour to the eye, which gets a little darker for it. */
const nearlyReadable = 3.4;
/** How much at a time a ground gets darker, or lighter. */
const step = 0.03;
/** Words on it can lose that much to what is under the pointer and still read well. */
const roomy = 7.5;

export interface FullGround {
  /** What it is filled with: one colour, or several from its start to its end. */
  stops: string[];
  /** The side of the Theme whose words are made for it. */
  side: Side;
  /** The words that read best on it. */
  ink: string;
}

/** What lies between these colours, and the colours themselves. */
export const between = (stops: readonly string[]): string[] =>
  stops.flatMap((stop, at) => {
    const next = stops[at + 1];
    return next === undefined
      ? [stop]
      : [0, 0.25, 0.5, 0.75].map((share) => mix(stop, next, share));
  });

const leastOn = (stops: readonly string[], ink: string): number =>
  Math.min(...between(stops).map((stop) => contrastRatio(linearSrgbOf(ink), linearSrgbOf(stop))));

/** These colours as they can be filled with: as they were picked, or as near to that as words on them allow. */
export function fullGround(picked: readonly string[]): FullGround {
  const [onWhite, onBlack] = [leastOn(picked, white), leastOn(picked, black)];
  const ink = onWhite >= nearlyReadable || onWhite > onBlack ? white : black;
  const away = ink === white ? black : white;
  const until = (stops: readonly string[]): string[] => {
    for (let share = 0; share < 1; share += step) {
      const moved = stops.map((stop) => mix(stop, away, share));
      if (leastOn(moved, ink) >= readable) return moved;
    }
    return stops.map(() => away);
  };
  // Each for itself first, so that one that is hard to read on doesn't wash out the others.
  const stops = until(picked.flatMap((stop) => until([stop])));
  return { stops, side: ink === white ? "dark" : "light", ink };
}

/** The same colours a little further from the words, for what is under the pointer. */
export const hoverOf = ({ stops, ink }: FullGround): string =>
  mix(stops[0]!, ink === white ? black : white, 0.12);

export interface FullColours {
  /** In place of the Theme's, every one that is another. */
  tokens: Record<string, string>;
  /** All that words may be set on. */
  grounds: string[];
  card: string;
  band: string;
}

/**
 * What all that stands in such a box is drawn with, by how `wordsOn` finds words for grounds:
 * it gets what is drawn so far, and gives null where not all can be read.
 */
export function fullColours(
  picked: readonly string[],
  /** The colour of links and buttons in it, as near as it can be read there. */
  main: string,
  theme: Theme,
  wordsOn: (
    all: Record<string, string>,
    grounds: LinearRgb[],
    main: string,
  ) => Record<string, string> | null,
): FullColours & { ground: FullGround } {
  const ground = fullGround(picked);
  const { side, ink } = ground;
  const away = ink === white ? black : white;
  for (let share = 0; ; share += step) {
    const isLast = share >= 1;
    const stops = ground.stops.map((stop) => (isLast ? away : mix(stop, away, share)));
    const found = coloursOn(stops, main, theme[side].tokens, side, ink, wordsOn, isLast);
    if (found) return { ...found, ground: { ...ground, stops } };
  }
}

function coloursOn(
  stops: string[],
  main: string,
  theirs: Record<string, string>,
  side: Side,
  ink: string,
  wordsOn: Parameters<typeof fullColours>[3],
  /** The person's own Theme may be hard to read by itself: the words are the ink then. */
  isLast: boolean,
): FullColours | null {
  const all = between(stops);
  const page = all[Math.floor(all.length / 2)]!;
  const toward = leastOn(stops, ink) >= roomy ? ink : ink === white ? black : white;
  const over = (share: number) => translucent(toward, share);
  const drawn = {
    ...theirs,
    background: page,
    muted: mix(page, toward, 0.1),
    accent: over(0.08),
    chosen: over(0.14),
    chip: over(0.1),
    selected: over(0.18),
    border: mix(page, ink, 0.22),
    input: mix(page, ink, 0.45),
    "field-line": mix(page, ink, 0.45),
    "field-focus": mix(page, ink, 0.7),
  };
  const [card, band] = [mix(page, toward, 0.07), mix(page, toward, 0.14)];
  const grounds = [...all, card];
  const words = wordsOn(drawn, grounds.map(linearSrgbOf), main);
  if (!words && !isLast) return null;
  const tone = words?.["link"] ?? ink;
  const button = onButton(tone);
  /** Marks and signs, which need less than words do. */
  const marks = Object.entries(theirs)
    .filter(([name]) => /^(?:chart|icon)-/.test(name))
    .map(([name, own]) => [name, readableOn(own, grounds.map(linearSrgbOf), 3) ?? ink]);
  return {
    tokens: {
      ...drawn,
      ...Object.fromEntries(marks),
      ...words,
      primary: tone,
      "primary-foreground": button.text,
      "primary-hover": button.hover,
      ...paleButton(tone, page, side),
      "chart-1": tone,
    },
    grounds,
    card,
    band,
  };
}
