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

/** Everything a Page's look sets; what isn't there is as the Theme has it. */
export const pageStyle = z.object({ cover: pageCover.optional() });
export type PageStyle = z.infer<typeof pageStyle>;

/** One part of a Page's look, on its own in the history and for an Undo; null for none. */
export const stylePart = z.discriminatedUnion("part", [
  z.object({ part: z.literal("cover"), to: pageCover.nullable() }),
]);
export type StylePart = z.infer<typeof stylePart>;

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
