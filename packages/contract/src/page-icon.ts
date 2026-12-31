// What a Page's icon and a callout's may be: one emoji, or one of Loom's own icons, in a
// colour or not. Both are one text (docs/adr/0026-an-icon-is-one-text.md), and only this
// file knows how one of Loom's is written: `:rocket:`, or `:rocket/blue:`.

import { z } from "zod";
import { optionColours, type OptionColour } from "./database-setup.ts";
import { iconNames, type IconName } from "./icon-names.ts";
import { maxPageIcon } from "./page-limits.ts";

const drawn = new RegExp(`^:([a-z\\d-]+)(?:/(${optionColours.join("|")}))?:$`);

/** One emoji, or an icon by a name; not only by one that is known, as a list may come from a newer Loom. */
export const pageIcon = z
  .string()
  .max(maxPageIcon)
  .refine((icon) => /^\p{RGI_Emoji}$/v.test(icon) || drawn.test(icon), {
    error: "An icon is one emoji, or one of Loom's own",
  });

export interface DrawnIcon {
  name: IconName;
  /** Null is the colour of the words around it. */
  colour: OptionColour | null;
}

const known = new Set<string>(iconNames);

/** Which of Loom's own icons this is; null for an emoji and for a name that there is none by. */
export function drawnIcon(icon: string): DrawnIcon | null {
  const [, name, colour] = drawn.exec(icon) ?? [];
  if (name === undefined || !known.has(name)) return null;
  return { name: name as IconName, colour: (colour as OptionColour | undefined) ?? null };
}

/** The same as it is kept. */
export const drawnIconText = ({ name, colour }: DrawnIcon): string =>
  colour ? `:${name}/${colour}:` : `:${name}:`;

/** The emoji it is, for where only words can stand; null for one of Loom's own. */
export const emojiIn = (icon: string | null): string | null =>
  icon === null || drawn.test(icon) ? null : icon;
