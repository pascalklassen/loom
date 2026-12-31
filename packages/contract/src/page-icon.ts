// What a Page's icon and a callout's may be: one emoji, or one of Loom's own icons, in a
// colour or not. Both are one text (docs/adr/0026-an-icon-is-one-text.md), and only this
// file knows how one of Loom's is written: `:rocket:`, or `:rocket/blue:`.

import { z } from "zod";
import { optionColours, type OptionColour } from "./database-setup.ts";
import { iconNamed } from "./icon-names.ts";
import { maxPageIcon } from "./page-limits.ts";

const drawn = new RegExp(`^:([a-z\\d_-]+)(?:/(${optionColours.join("|")}))?:$`);

/** One emoji, or an icon by a name; not only by one that is known, as a list may come from a newer Loom. */
export const pageIcon = z
  .string()
  .max(maxPageIcon)
  .refine((icon) => /^\p{RGI_Emoji}$/v.test(icon) || drawn.test(icon), {
    error: "An icon is one emoji, or one of Loom's own",
  });

export interface DrawnIcon {
  /** One of `iconNames`, or one of Lucide's that has no match among them (icon-names.ts). */
  name: string;
  /** Null is the colour of the words around it. */
  colour: OptionColour | null;
}

/** Which of Loom's own icons this is; null for an emoji and for a name that there is none by. */
export function drawnIcon(icon: string): DrawnIcon | null {
  const [, name, colour] = drawn.exec(icon) ?? [];
  const now = name === undefined ? null : iconNamed(name);
  if (now === null) return null;
  return { name: now, colour: (colour as OptionColour | undefined) ?? null };
}

/** The same as it is kept. */
export const drawnIconText = ({ name, colour }: DrawnIcon): string =>
  colour ? `:${name}/${colour}:` : `:${name}:`;

/** The emoji it is, for where only words can stand; null for one of Loom's own. */
export const emojiIn = (icon: string | null): string | null =>
  icon === null || drawn.test(icon) ? null : icon;
