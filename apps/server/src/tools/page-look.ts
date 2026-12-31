// How a Page looks as an agent gives it, and as it is told of it: every part but the
// cover (cover.ts), whose pictures have to be brought first.

import {
  plainParts,
  withStylePart,
  wordedParts,
  type LoomToolInput,
  type PageCover,
  type PageStyle,
  type StylePart,
} from "@loom/contract";
import { ToolRefusal } from "../agents/agent-tool.ts";

export type AskedStyle = NonNullable<LoomToolInput<"edit">["edits"][number]["style"]>;

/** The parts that this sets, on top of how the Page looks. Null for all of them as the Theme has them. */
export function partsFrom(asked: AskedStyle | null, was: PageStyle | undefined): StylePart[] {
  if (asked === null) return wordedParts.map((part) => ({ part, to: null }));
  const { color, tint, font, textSize, headings, cards } = asked;
  const parts: StylePart[] = [];
  if (color === null) {
    if (tint) throw new ToolRefusal("`tint` is a tint of the `color`: leave it out without one.");
    parts.push({ part: "colour", to: null });
  } else if (color !== undefined || tint !== undefined) {
    const main = color ?? was?.colour?.main;
    if (!main) throw new ToolRefusal("`tint` is a tint of the `color`: give that too.");
    parts.push({ part: "colour", to: { main, tint: tint ?? was?.colour?.tint ?? "soft" } });
  }
  if (font !== undefined || textSize !== undefined) {
    const before = was?.letters ?? plainParts.letters;
    const to = { font: font ?? before.font, size: textSize ?? before.size };
    parts.push({ part: "letters", to: isPlain(to, plainParts.letters) ? null : to });
  }
  if (headings === null) parts.push({ part: "headings", to: null });
  else if (headings) {
    const { color: colour, ...others } = given(headings);
    const before = was?.headings ?? plainParts.headings;
    const to = { ...before, ...others, ...(colour === undefined ? {} : { colour }) };
    parts.push({ part: "headings", to: isPlain(to, plainParts.headings) ? null : to });
  }
  if (cards === null) parts.push({ part: "cards", to: null });
  else if (cards) {
    const { on, ...others } = { ...(was?.cards ?? plainParts.cards), ...given(cards) };
    parts.push({ part: "cards", to: { on: [...new Set(on)], ...others } });
  }
  return parts;
}

/** The look of a new Page; undefined for none of its own. */
export function newStyle(
  cover: PageCover | null,
  asked: AskedStyle | undefined,
): PageStyle | undefined {
  const parts: StylePart[] = [{ part: "cover", to: cover }];
  if (asked) parts.push(...partsFrom(asked, undefined));
  return parts.reduce<PageStyle | undefined>(withStylePart, undefined);
}

/** Without what isn't given, which would write over what is there. */
const given = <Asked extends object>(asked: Asked) =>
  Object.fromEntries(Object.entries(asked).filter(([, value]) => value !== undefined)) as {
    [Key in keyof Asked]?: Exclude<Asked[Key], undefined>;
  };

const isPlain = <Part extends object>(part: Part, plain: Part) =>
  (Object.keys(plain) as (keyof Part)[]).every((key) => part[key] === plain[key]);

/** The same as it would give it, in a sentence; empty when nothing is set. */
export function styleForAgent(style: PageStyle | undefined): string {
  const { colour, letters, headings, cards } = style ?? {};
  const said = {
    ...(colour && { color: colour.main, tint: colour.tint }),
    ...(letters && { font: letters.font, textSize: letters.size }),
    ...(headings && {
      headings: {
        color: headings.colour,
        size: headings.size,
        weight: headings.weight,
        mark: headings.mark,
      },
    }),
    ...(cards && { cards }),
  };
  return Object.keys(said).length === 0 ? "" : `Its style is ${JSON.stringify(said)}.`;
}
