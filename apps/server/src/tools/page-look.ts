// How a Page looks as an agent gives it, and as it is told of it: every part but the
// cover (cover.ts), whose pictures have to be brought first.

import {
  fold,
  maxFigureLooks,
  plainFigureLook,
  plainParts,
  withStylePart,
  wordedParts,
  maxLooks,
  plainLook,
  type BoxLook,
  type LoomToolInput,
  type NamedLook,
  type PageCover,
  type PageFigures,
  type PageStyle,
  type SolidBoxLook,
  type StylePart,
} from "@loom/contract";
import { looksIn } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import { ToolRefusal } from "../agents/agent-tool.ts";

export type AskedStyle = NonNullable<LoomToolInput<"edit">["edits"][number]["style"]>;

/** The parts that this sets, on top of how the Page looks. Null for all of them as the Theme has them. */
export function partsFrom(asked: AskedStyle | null, was: PageStyle | undefined): StylePart[] {
  if (asked === null) return wordedParts.map((part) => ({ part, to: null }));
  const { color, tint, font, textSize, headings, cards } = asked;
  const { callouts, figures, looks } = asked;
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
  if (callouts !== undefined) {
    const before = was?.callouts ?? plainParts.callouts;
    parts.push({ part: "callouts", to: callouts && boxFrom(callouts, before) });
  }
  // A color is a color in all of these.
  for (const part of ["dividers", "tables"] as const) {
    const its = asked[part];
    if (its === undefined) continue;
    const { color: colour, ...others } = given(its ?? {});
    const to = {
      ...(was?.[part] ?? plainParts[part]),
      ...others,
      ...(colour === undefined ? {} : { colour }),
    };
    const isNone = its === null || (part !== "tables" && isPlain(to, plainParts[part]));
    parts.push({ part, to: isNone ? null : to } as StylePart);
  }
  if (figures !== undefined) {
    parts.push({ part: "figures", to: figures && figuresFrom(figures, was?.figures) });
  }
  if (looks !== undefined) {
    const to = looks && looksFrom(looks, was?.looks ?? []);
    parts.push({ part: "looks", to: to?.length ? to : null });
  }
  return parts;
}

type AskedBox = NonNullable<AskedStyle["callouts"]>;

function boxFrom<Look extends SolidBoxLook>(
  asked: Omit<AskedBox, "fill"> & { fill?: Look["fill"] | undefined },
  before: Look,
): Look {
  const { color: colour, words, ...others } = given(asked);
  return {
    ...before,
    ...others,
    ...(colour === undefined ? {} : { colour }),
    ...(words === undefined ? {} : { words: words === "colored" ? "coloured" : "theme" }),
  };
}

/** Null for figures as the Theme has them. */
function figuresFrom(
  { color, standsOut, cards, each }: NonNullable<AskedStyle["figures"]>,
  was: PageFigures = plainParts.figures,
): PageFigures | null {
  const looks = new Map(was.each?.map(({ name, ...look }): [string, SolidBoxLook] => [name, look]));
  for (const [asked, look] of Object.entries(each ?? {})) {
    // As a View finds them: in any case.
    const name = [...looks.keys()].find((its) => fold(its) === fold(asked)) ?? asked;
    if (look === null) looks.delete(name);
    else looks.set(name, boxFrom(look, looks.get(name) ?? plainFigureLook));
  }
  if (looks.size > maxFigureLooks) {
    throw new ToolRefusal(
      `A Page has at most ${maxFigureLooks} figures with a look of their own: take one away with null first.`,
    );
  }
  const to: PageFigures = {
    colour: color ?? was.colour,
    standsOut: standsOut === undefined ? was.standsOut : standsOut,
    ...((cards ?? was.cards) ? { cards: true } : {}),
    ...(looks.size > 0 ? { each: [...looks].map(([name, look]) => ({ name, ...look })) } : {}),
  };
  const isNone = !to.cards && !to.each && isPlain(to, plainParts.figures);
  return isNone ? null : to;
}

/** The looks of a Page with these changed, added or, by null, taken away. */
function looksFrom(
  asked: NonNullable<AskedStyle["looks"]>,
  was: readonly NamedLook[],
): NamedLook[] {
  const looks = new Map(was.map(({ name, ...look }): [string, BoxLook] => [name, look]));
  for (const [name, look] of Object.entries(asked)) {
    if (look === null) looks.delete(name);
    else looks.set(name, boxFrom(look, looks.get(name) ?? plainLook));
  }
  if (looks.size > maxLooks) {
    throw new ToolRefusal(`A Page has at most ${maxLooks} looks: take one away with null first.`);
  }
  return [...looks].map(([name, look]) => ({ name, ...look }));
}

const boxForAgent = ({ colour, fill, edge, words }: SolidBoxLook) => ({
  color: colour,
  fill,
  edge,
  words: words === "coloured" ? "colored" : words,
});

const byName = (looks: readonly (SolidBoxLook & { name: string })[]) =>
  Object.fromEntries(looks.map((look) => [look.name, boxForAgent(look)]));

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

/** The looks that a text asks for and its Page doesn't have, in a sentence; empty when there are none. */
export function looksMissing(doc: Node, style: PageStyle | undefined): string {
  const has = new Set(style?.looks?.map(({ name }) => name));
  const missing = [...looksIn(doc)].filter((name) => !has.has(name));
  return missing.length === 0
    ? ""
    : `It has no look called ${missing.map((name) => JSON.stringify(name)).join(" or ")}, so those blocks look like any others until \`style\` has one`;
}

/** The same as it would give it, in a sentence; empty when nothing is set. */
export function styleForAgent(style: PageStyle | undefined): string {
  const { colour, letters, headings, cards, callouts, dividers, tables, figures, looks } =
    style ?? {};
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
    ...(callouts && { callouts: boxForAgent(callouts) }),
    ...(dividers && { dividers: { color: dividers.colour, line: dividers.line } }),
    ...(tables && { tables: { color: tables.colour, fill: tables.fill, line: tables.line } }),
    ...(figures && {
      figures: {
        color: figures.colour,
        standsOut: figures.standsOut,
        ...(figures.cards && { cards: true }),
        ...(figures.each && { each: byName(figures.each) }),
      },
    }),
    ...(looks && { looks: byName(looks) }),
  };
  return Object.keys(said).length === 0 ? "" : `Its style is ${JSON.stringify(said)}.`;
}
