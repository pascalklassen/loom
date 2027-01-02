// How a Page looks, as values that Loom draws, never as CSS
// (docs/adr/0017-a-page-style-is-values-not-css.md). Apart from page.ts, as Loom's tools
// take the same values from an agent.

import { z } from "zod";
import { attachmentId } from "./attachment.ts";
import { optionColours } from "./database-setup.ts";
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

/** How much of its colour a box is filled with. */
export const boxFill = z.enum(["none", "soft", "strong"]);

/** How a box around words is drawn. */
export const boxLook = z.object({
  /** The Page's main colour, a grey of the Theme's, or one of its own. */
  colour: z.union([z.enum(["main", "quiet"]), styleColour]),
  fill: boxFill,
  /** A line around it, or a thick one down its side. */
  edge: z.enum(["none", "thin", "strong", "side"]),
  /** Whether its words and headings are in its colour too. */
  words: z.enum(["theme", "coloured"]),
});
export type BoxLook = z.infer<typeof boxLook>;

/** What a card in the text can be filled with (packages/pages/src/card-block.ts), in the order they are offered. */
export const cardColours = ["gray", ...optionColours] as const;
export type CardColour = (typeof cardColours)[number];

export const maxLookName = 40;
/** What a look is called that Claude makes for a Page, such as "Warning". */
export const lookName = z.string().trim().min(1).max(maxLookName);
export const namedLook = boxLook.extend({ name: lookName });
export type NamedLook = z.infer<typeof namedLook>;
export const maxLooks = 12;
/** In the order they were made. */
export const pageLooks = z
  .array(namedLook)
  .min(1)
  .max(maxLooks)
  .refine((looks) => new Set(looks.map(({ name }) => name)).size === looks.length);

export const pageDividers = z.object({
  colour: z.union([z.enum(["theme", "main"]), styleColour]),
  line: z.enum(["thin", "thick", "dashed", "dotted"]),
});
export type PageDividers = z.infer<typeof pageDividers>;

/** The first row of a table, where it has headings. */
export const pageTables = z.object({
  colour: z.union([z.enum(["theme", "main"]), styleColour]),
  fill: boxFill,
  /** Under it. */
  line: z.enum(["none", "thin", "strong"]),
});
export type PageTables = z.infer<typeof pageTables>;

/** What a figure is called, as its View shows it. */
export const figureCalled = z.string().trim().min(1).max(200);
/**
 * A box that can also be all of its colour, with the words in white or in black. Only where
 * nothing but words stands in it: a tag or a row has a fill of its own, which is made for the
 * Theme's side and not for a ground like that.
 */
export const solidBoxLook = boxLook.extend({ fill: z.enum([...boxFill.options, "full"]) });
export type SolidBoxLook = z.infer<typeof solidBoxLook>;
export const maxFigureLooks = 24;

/** The large numbers of the Views in its text. */
export const pageFigures = z.object({
  colour: z.union([z.enum(["theme", "main"]), styleColour]),
  /** What the one is called that is set off from the others. */
  standsOut: figureCalled.nullable(),
  /** Whether each stands in a card of its own, in place of one around them all. */
  cards: z.literal(true).optional(),
  /** Those that look their own way, by their names. */
  each: z
    .array(solidBoxLook.extend({ name: figureCalled }))
    .min(1)
    .max(maxFigureLooks)
    .optional(),
});
export type PageFigures = z.infer<typeof pageFigures>;

/** Every part of a Page's look. Each is changed on its own. */
const parts = {
  cover: pageCover,
  colour: pageColour,
  letters: pageLetters,
  headings: pageHeadings,
  cards: pageCards,
  callouts: boxLook,
  dividers: pageDividers,
  tables: pageTables,
  figures: pageFigures,
  looks: pageLooks,
};

/** Everything a Page's look sets; what isn't there is as the Theme has it. */
export const pageStyle = z.object(parts).partial();
export type PageStyle = z.infer<typeof pageStyle>;
export type StylePartName = keyof typeof parts;
export const stylePartNames = Object.keys(parts) as StylePartName[];
/** All of them but the cover, which is drawn where the others are told in words. */
export const wordedParts = [
  "colour",
  "letters",
  "headings",
  "cards",
  "callouts",
  "dividers",
  "tables",
  "figures",
  "looks",
] as const;
export type WordedPart = (typeof wordedParts)[number];

/** One part of a Page's look, on its own in the history and for an Undo; null for none. */
export const stylePart = z.discriminatedUnion("part", [
  z.object({ part: z.literal("cover"), to: pageCover.nullable() }),
  z.object({ part: z.literal("colour"), to: pageColour.nullable() }),
  z.object({ part: z.literal("letters"), to: pageLetters.nullable() }),
  z.object({ part: z.literal("headings"), to: pageHeadings.nullable() }),
  z.object({ part: z.literal("cards"), to: pageCards.nullable() }),
  z.object({ part: z.literal("callouts"), to: boxLook.nullable() }),
  z.object({ part: z.literal("dividers"), to: pageDividers.nullable() }),
  z.object({ part: z.literal("tables"), to: pageTables.nullable() }),
  z.object({ part: z.literal("figures"), to: pageFigures.nullable() }),
  z.object({ part: z.literal("looks"), to: pageLooks.nullable() }),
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
  beforeAndAfter("callouts", boxLook),
  beforeAndAfter("dividers", pageDividers),
  beforeAndAfter("tables", pageTables),
  beforeAndAfter("figures", pageFigures),
  beforeAndAfter("looks", pageLooks),
]);
export type StyleEdit = z.infer<typeof styleEdit>;

/** What each part is that nobody has set, for what sets only some of it. */
export const plainParts = {
  letters: { font: "theme", size: "normal" },
  headings: { colour: "theme", size: "normal", weight: "normal", mark: "none" },
  cards: { on: ["columns", "views"], fill: "plain", edge: "thin", corners: 12, spacing: "normal" },
  callouts: { colour: "main", fill: "soft", edge: "none", words: "theme" },
  dividers: { colour: "theme", line: "thin" },
  tables: { colour: "main", fill: "soft", line: "none" },
  figures: { colour: "theme", standsOut: null },
} as const satisfies {
  [Part in Exclude<StylePartName, "cover" | "colour" | "looks">]: PageStyle[Part];
};
/** What a figure has of a look of its own that isn't said: it is there to be seen. */
export const plainFigureLook: BoxLook = {
  colour: "main",
  fill: "soft",
  edge: "none",
  words: "coloured",
};
/** What a new look has that isn't said. */
export const plainLook = plainParts.callouts;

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
