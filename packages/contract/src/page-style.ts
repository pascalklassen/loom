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

/** How large words can be that are set off from the others. */
export const wordSize = z.enum(["small", "normal", "large", "larger", "huge"]);
export type WordSize = z.infer<typeof wordSize>;
export const wordWeight = z.enum(["light", "normal", "heavy"]);
export const wordAlign = z.enum(["start", "center", "end"]);

export const pageLetters = z.object({ font: styleFont, size: styleSize });
export type PageLetters = z.infer<typeof pageLetters>;

/** How the title over the text looks. */
export const pageTitleLook = z.object({
  /** As the Theme has it, in the main colour, set back, or in one of its own. */
  colour: z.union([z.enum(["theme", "main", "quiet"]), styleColour]),
  size: wordSize,
  weight: wordWeight,
  /** One of its own; left out, that of the Page. */
  font: styleFont.optional(),
  /** Left out, where a line starts. */
  align: wordAlign.optional(),
});
export type PageTitleLook = z.infer<typeof pageTitleLook>;

export const pageHeadings = pageTitleLook.extend({
  /** A line under each, or a band behind it. */
  mark: z.enum(["none", "line", "band"]),
});
export type PageHeadings = z.infer<typeof pageHeadings>;

/** What a box or a card throws on the page behind it. */
export const styleShadow = z.enum(["none", "soft", "strong"]);
/** The room between an edge and what is inside. */
export const styleSpacing = z.enum(["tight", "normal", "roomy"]);
/** How round corners are, in pixels. */
export const styleCorners = z.int().min(0).max(28);

/** What can stand in cards: columns, sections that fold, and the Views of Databases. */
export const cardsOn = z.enum(["columns", "folds", "views"]);

export const pageCards = z.object({
  on: z.array(cardsOn).min(1),
  /** The page's own colour, raised a little from a tinted one, or a tint. */
  fill: z.enum(["plain", "tinted"]),
  edge: z.enum(["none", "thin", "strong"]),
  corners: styleCorners,
  spacing: styleSpacing,
  /** Left out, none. */
  shadow: styleShadow.optional(),
});
export type PageCards = z.infer<typeof pageCards>;

/** The colours of a chart, for its bars, lines and parts in their order. Further ones are the Theme's. */
export const pageCharts = z.object({ colours: z.array(styleColour).min(1).max(4) });
export type PageCharts = z.infer<typeof pageCharts>;

/** The buttons that stand among its words: New over the rows of a Database, and those the person put there. */
export const pageButtons = z.object({
  /** The main colour where it stands, a grey of the Theme's, or one of its own. */
  colour: z.union([z.enum(["main", "quiet"]), styleColour]),
  /** All of its colour, a paler one, a line around it, or its words alone. */
  kind: z.enum(["solid", "soft", "outlined", "plain"]),
  /** Left out, those of the Theme's. */
  corners: styleCorners.optional(),
});
export type PageButtons = z.infer<typeof pageButtons>;

/** How much of its colour a box is filled with: “full” is all of it, with words that read well on that. */
export const boxFill = z.enum(["none", "soft", "strong", "full"]);

/**
 * How a box is drawn, and the words in it: around blocks, around words in a line, or around a
 * figure. What may be left out is as it is around the box.
 */
export const boxLook = z.object({
  /** The Page's main colour, a grey of the Theme's, or one of its own. */
  colour: z.union([z.enum(["main", "quiet"]), styleColour]),
  fill: boxFill,
  /** A line around it, a thick one down its side, or one over or under it. */
  edge: z.enum(["none", "thin", "strong", "dashed", "dotted", "side", "top", "bottom"]),
  /** Whether its words and headings are in its colour too. */
  words: z.enum(["theme", "coloured"]),
  /** Colours that run into each other, in place of the fill. */
  gradient: z
    .object({
      colours: gradientColours,
      /** Where it leads, as that of a cover. */
      angle: z.int().min(0).max(359),
    })
    .optional(),
  /** Left out, those of the Page's cards. */
  corners: styleCorners.optional(),
  shadow: styleShadow.optional(),
  /** Left out, normal, and none for a box that nothing shows of. */
  spacing: styleSpacing.optional(),
  font: styleFont.optional(),
  size: wordSize.optional(),
  weight: wordWeight.optional(),
  align: wordAlign.optional(),
  /** Of what stands in it. Left out, those of the Page. */
  charts: pageCharts.optional(),
  buttons: pageButtons.optional(),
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

/** A table in the text, and that of a View: the first row, where it has headings, and the rows. */
export const pageTables = z.object({
  colour: z.union([z.enum(["theme", "main"]), styleColour]),
  fill: boxFill,
  /** Under it. */
  line: z.enum(["none", "thin", "strong"]),
  /** Between the rows. Left out, as the Theme has them. */
  rows: z.enum(["none", "thin", "strong"]).optional(),
  /** Whether every other row has a fill. */
  stripes: z.literal(true).optional(),
  /** Whether the tables of Databases look so too, and not just those of the text. */
  databases: z.literal(true).optional(),
});
export type PageTables = z.infer<typeof pageTables>;

/** What a figure is called, as its View shows it. */
export const figureCalled = z.string().trim().min(1).max(200);
/** What a figure can look like: a number takes its size and place from the card it stands in. */
export const figureLook = boxLook
  .pick({ colour: true, fill: true, words: true })
  .extend({ edge: z.enum(["none", "thin", "strong", "side"]) });
export type FigureLook = z.infer<typeof figureLook>;
export const maxFigureLooks = 24;
/** How much of its row a figure takes, in twelfths as columns are. */
export const figureWidth = z.number().int().min(2).max(12);

/** The large numbers of the Views in its text. */
export const pageFigures = z.object({
  colour: z.union([z.enum(["theme", "main"]), styleColour]),
  /** What the one is called that is set off from the others. */
  standsOut: figureCalled.nullable(),
  /** Whether each stands in a card of its own, in place of one around them all. */
  cards: z.literal(true).optional(),
  /** Those that look their own way, by their names. */
  each: z
    .array(figureLook.extend({ name: figureCalled }))
    .min(1)
    .max(maxFigureLooks)
    .optional(),
  /** Those that are wider or narrower than a quarter of a row, by their names. */
  widths: z
    .array(z.object({ name: figureCalled, width: figureWidth }))
    .min(1)
    .max(maxFigureLooks)
    .optional(),
});
export type PageFigures = z.infer<typeof pageFigures>;

/**
 * Every part of a Page's look. Each is changed on its own. What a Repeat's rows follow is kept by
 * these names beside "title" and "icon" (repeated-rows.ts), so none of them can be called that.
 */
const parts = {
  cover: pageCover,
  colour: pageColour,
  letters: pageLetters,
  pageTitle: pageTitleLook,
  headings: pageHeadings,
  cards: pageCards,
  callouts: boxLook,
  dividers: pageDividers,
  tables: pageTables,
  figures: pageFigures,
  charts: pageCharts,
  buttons: pageButtons,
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
  "pageTitle",
  "headings",
  "cards",
  "callouts",
  "dividers",
  "tables",
  "figures",
  "charts",
  "buttons",
  "looks",
] as const;
export type WordedPart = (typeof wordedParts)[number];

/** One part of a Page's look, on its own in the history and for an Undo; null for none. */
export const stylePart = z.discriminatedUnion("part", [
  z.object({ part: z.literal("cover"), to: pageCover.nullable() }),
  z.object({ part: z.literal("colour"), to: pageColour.nullable() }),
  z.object({ part: z.literal("letters"), to: pageLetters.nullable() }),
  z.object({ part: z.literal("pageTitle"), to: pageTitleLook.nullable() }),
  z.object({ part: z.literal("headings"), to: pageHeadings.nullable() }),
  z.object({ part: z.literal("cards"), to: pageCards.nullable() }),
  z.object({ part: z.literal("callouts"), to: boxLook.nullable() }),
  z.object({ part: z.literal("dividers"), to: pageDividers.nullable() }),
  z.object({ part: z.literal("tables"), to: pageTables.nullable() }),
  z.object({ part: z.literal("figures"), to: pageFigures.nullable() }),
  z.object({ part: z.literal("charts"), to: pageCharts.nullable() }),
  z.object({ part: z.literal("buttons"), to: pageButtons.nullable() }),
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
  beforeAndAfter("pageTitle", pageTitleLook),
  beforeAndAfter("headings", pageHeadings),
  beforeAndAfter("cards", pageCards),
  beforeAndAfter("callouts", boxLook),
  beforeAndAfter("dividers", pageDividers),
  beforeAndAfter("tables", pageTables),
  beforeAndAfter("figures", pageFigures),
  beforeAndAfter("charts", pageCharts),
  beforeAndAfter("buttons", pageButtons),
  beforeAndAfter("looks", pageLooks),
]);
export type StyleEdit = z.infer<typeof styleEdit>;

/** What each part is that nobody has set, for what sets only some of it. */
export const plainParts = {
  letters: { font: "theme", size: "normal" },
  pageTitle: { colour: "theme", size: "normal", weight: "normal" },
  headings: { colour: "theme", size: "normal", weight: "normal", mark: "none" },
  cards: { on: ["columns", "views"], fill: "plain", edge: "thin", corners: 12, spacing: "normal" },
  callouts: { colour: "main", fill: "soft", edge: "none", words: "theme" },
  dividers: { colour: "theme", line: "thin" },
  tables: { colour: "main", fill: "soft", line: "none" },
  figures: { colour: "theme", standsOut: null },
  buttons: { colour: "main", kind: "solid" },
} as const satisfies {
  [Part in Exclude<StylePartName, "cover" | "colour" | "charts" | "looks">]: PageStyle[Part];
};
/** What a figure has of a look of its own that isn't said: it is there to be seen. */
export const plainFigureLook: FigureLook = {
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
