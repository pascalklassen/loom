// How a Page looks, as values that Loom draws, never as CSS
// (docs/adr/0017-a-page-style-is-values-not-css.md). Apart from page.ts, as Loom's tools
// take the same values from an agent.

import { z } from "zod";
import { attachmentId } from "./attachment.ts";
import { photoCredit } from "./photo.ts";

/** Such as #3d7ea6. */
export const styleColour = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** How high a cover stands. On a phone each is lower. */
export const coverHeight = z.enum(["low", "medium", "high"]);
export type CoverHeight = z.infer<typeof coverHeight>;

/** The colours of a gradient, from its start to its end. */
export const gradientColours = z.array(styleColour).min(2).max(4);

/** What stands across the top of a Page. */
export const pageCover = z.object({
  of: z.discriminatedUnion("type", [
    /** A picture that Loom has as an Attachment. */
    z.object({
      type: z.literal("picture"),
      id: attachmentId,
      name: z.string().min(1),
      /** Of a photo from Pexels. */
      by: photoCredit.optional(),
    }),
    z.object({
      type: z.literal("gradient"),
      colours: gradientColours,
      /** Where it leads, in degrees: 90 is to the right, 180 down. */
      angle: z.int().min(0).max(359),
    }),
  ]),
  height: coverHeight,
  /** Which part of a picture shows that is higher than its place: 0 is its top, 100 its bottom. */
  at: z.int().min(0).max(100),
});
export type PageCover = z.infer<typeof pageCover>;

/** How much of the main colour lies in what words are set on. */
export const styleTint = z.enum(["none", "soft", "strong"]);

/** The colour of links, buttons, boxes and charts, and of what the rest is tinted with. */
export const pageColour = z.object({ main: styleColour, tint: styleTint });
export type PageColour = z.infer<typeof pageColour>;

/** One of the fonts Loom brings, so that a Page looks the same everywhere; or the Theme's. */
export const styleFont = z.enum(["theme", "sans", "serif", "mono"]);
export const styleSize = z.enum(["small", "normal", "large"]);

export const pageLetters = z.object({ font: styleFont, size: styleSize });
export type PageLetters = z.infer<typeof pageLetters>;

export const pageHeadings = z.object({
  /** As the Theme has them, in the main colour, set back, or in one of their own. */
  colour: z.union([z.enum(["theme", "main", "quiet"]), styleColour]),
  size: styleSize,
  weight: z.enum(["light", "normal", "heavy"]),
  /** A line under each, or a band behind it. */
  mark: z.enum(["none", "line", "band"]),
});
export type PageHeadings = z.infer<typeof pageHeadings>;

/** What can stand in cards: columns, sections that fold, and the Views of Databases. */
export const cardsOn = z.enum(["columns", "folds", "views"]);

export const pageCards = z.object({
  on: z.array(cardsOn).min(1),
  /** The page's own colour, raised a little from a tinted one, or a tint. */
  fill: z.enum(["plain", "tinted"]),
  edge: z.enum(["none", "thin", "strong"]),
  /** How round they are, in pixels. */
  corners: z.int().min(0).max(28),
  spacing: z.enum(["tight", "normal", "roomy"]),
});
export type PageCards = z.infer<typeof pageCards>;

/** Every part of a Page's look. Each is changed on its own. */
const parts = {
  cover: pageCover,
  colour: pageColour,
  letters: pageLetters,
  headings: pageHeadings,
  cards: pageCards,
};

/** Everything a Page's look sets; what isn't there is as the Theme has it. */
export const pageStyle = z.object(parts).partial();
export type PageStyle = z.infer<typeof pageStyle>;
export type StylePartName = keyof typeof parts;
export const stylePartNames = Object.keys(parts) as StylePartName[];
/** All of them but the cover, which is drawn where the others are told in words. */
export const wordedParts = ["colour", "letters", "headings", "cards"] as const;
export type WordedPart = (typeof wordedParts)[number];

/** One part of a Page's look, on its own in the history and for an Undo; null for none. */
export const stylePart = z.discriminatedUnion("part", [
  z.object({ part: z.literal("cover"), to: pageCover.nullable() }),
  z.object({ part: z.literal("colour"), to: pageColour.nullable() }),
  z.object({ part: z.literal("letters"), to: pageLetters.nullable() }),
  z.object({ part: z.literal("headings"), to: pageHeadings.nullable() }),
  z.object({ part: z.literal("cards"), to: pageCards.nullable() }),
]);
export type StylePart = z.infer<typeof stylePart>;

const beforeAndAfter = <Name extends StylePartName, Value extends z.ZodType>(
  part: Name,
  value: Value,
) =>
  z.object({
    type: z.literal("style"),
    part: z.literal(part),
    to: value.nullable(),
    before: value.nullable(),
  });
/** One part of a look, changed; null where there is none. */
export const styleEdit = z.discriminatedUnion("part", [
  beforeAndAfter("cover", pageCover),
  beforeAndAfter("colour", pageColour),
  beforeAndAfter("letters", pageLetters),
  beforeAndAfter("headings", pageHeadings),
  beforeAndAfter("cards", pageCards),
]);
export type StyleEdit = z.infer<typeof styleEdit>;

/** What each part is that nobody has set, for what sets only some of it. */
export const plainParts = {
  letters: { font: "theme", size: "normal" },
  headings: { colour: "theme", size: "normal", weight: "normal", mark: "none" },
  cards: { on: ["columns", "views"], fill: "plain", edge: "thin", corners: 12, spacing: "normal" },
} as const satisfies { [Part in "letters" | "headings" | "cards"]: PageStyle[Part] };

/** One part of a look, on its own. */
export const partOf = (style: PageStyle | undefined, part: StylePartName): StylePart =>
  ({ part, to: style?.[part] ?? null }) as StylePart;

/** The same look with one part changed. Undefined when nothing is left of it. */
export function withStylePart(
  style: PageStyle | undefined,
  { part, to }: StylePart,
): PageStyle | undefined {
  const { [part]: _before, ...others } = style ?? {};
  const now = to === null ? others : { ...others, [part]: to };
  return Object.keys(now).length > 0 ? now : undefined;
}

/** Which Attachments a look shows. */
export const attachmentsOfStyle = (style: PageStyle | undefined): string[] =>
  style?.cover?.of.type === "picture" ? [style.cover.of.id] : [];
