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
  type PageButtons,
  type PageCards,
  type PageCover,
  type PageDividers,
  type PageFigures,
  type PageStyle,
  type PageTables,
  type PageTitleLook,
  type FigureLook,
  type StylePart,
} from "@loom/contract";
import { looksIn } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import { ToolRefusal } from "../agents/agent-tool.ts";

export type AskedStyle = NonNullable<LoomToolInput<"edit">["edits"][number]["style"]>;

/** The parts that this sets, on top of how the Page looks. Null for all of them as the Theme has them. */
export function partsFrom(asked: AskedStyle | null, was: PageStyle | undefined): StylePart[] {
  if (asked === null) return wordedParts.map((part) => ({ part, to: null }));
  const { color, tint, font, textSize, cards } = asked;
  const { callouts, dividers, tables, figures, charts, buttons, looks } = asked;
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
  for (const part of ["pageTitle", "headings"] as const) {
    const its = asked[part === "pageTitle" ? "title" : part];
    if (its === undefined) continue;
    const { color: colour, ...others } = its ?? {};
    const before: PageTitleLook = was?.[part] ?? plainParts[part];
    const to = changed(before, { ...others, colour });
    const isNone = its === null || (!to.font && !to.align && isPlain(to, plainParts[part]));
    parts.push({ part, to: isNone ? null : to } as StylePart);
  }
  if (cards === null) parts.push({ part: "cards", to: null });
  else if (cards) {
    const { on, ...others } = changed<PageCards>(was?.cards ?? plainParts.cards, cards);
    parts.push({ part: "cards", to: { on: [...new Set(on)], ...others } });
  }
  if (callouts !== undefined) {
    const before = was?.callouts ?? plainParts.callouts;
    parts.push({ part: "callouts", to: callouts && boxFrom(callouts, before) });
  }
  if (dividers !== undefined) {
    const { color: colour, line } = dividers ?? {};
    const to = changed<PageDividers>(was?.dividers ?? plainParts.dividers, { colour, line });
    const isNone = dividers === null || isPlain(to, plainParts.dividers);
    parts.push({ part: "dividers", to: isNone ? null : to });
  }
  if (tables !== undefined) {
    const { color: colour, stripes, databases, ...others } = tables ?? {};
    const to = changed<PageTables>(was?.tables ?? plainParts.tables, {
      ...others,
      colour,
      // No is said by nothing.
      stripes: stripes === false ? null : stripes,
      databases: databases === false ? null : databases,
    });
    parts.push({ part: "tables", to: tables && to });
  }
  if (figures !== undefined) {
    parts.push({ part: "figures", to: figures && figuresFrom(figures, was?.figures) });
  }
  if (charts !== undefined) parts.push({ part: "charts", to: charts && { colours: charts } });
  if (buttons !== undefined) {
    parts.push({ part: "buttons", to: buttons && buttonsFrom(buttons, was?.buttons) });
  }
  if (looks !== undefined) {
    const to = looks && looksFrom(looks, was?.looks ?? []);
    parts.push({ part: "looks", to: to?.length ? to : null });
  }
  return parts;
}

type AskedBox = NonNullable<AskedStyle["callouts"]>;

function boxFrom(
  { color: colour, words, gradient, angle, charts, buttons, ...others }: AskedBox,
  before: BoxLook,
): BoxLook {
  const was = before.gradient;
  const colours = gradient === undefined ? was?.colours : gradient;
  // Another fill takes its place, unless it is given along with that.
  const isFilledAnew = gradient === undefined && angle === undefined && others.fill !== undefined;
  const runs = colours && !isFilledAnew ? { colours, angle: angle ?? was?.angle ?? 135 } : null;
  return changed(before, {
    ...others,
    colour,
    words: words && wordsAsked[words],
    gradient: runs,
    charts: charts && { colours: charts },
    buttons: buttons && buttonsFrom(buttons, before.buttons),
  });
}
const buttonsFrom = (
  { color: colour, ...others }: NonNullable<AskedStyle["buttons"]>,
  was: PageButtons = plainParts.buttons,
): PageButtons => changed<PageButtons>(was, { ...others, colour });
const wordsAsked = { colored: "coloured", theme: "theme" } as const;

/** Null for figures as the Theme has them. */
function figuresFrom(
  { color, standsOut, cards, each, widths }: NonNullable<AskedStyle["figures"]>,
  was: PageFigures = plainParts.figures,
): PageFigures | null {
  const looks = new Map(was.each?.map(({ name, ...look }): [string, FigureLook] => [name, look]));
  const wide = new Map(was.widths?.map(({ name, width }): [string, number] => [name, width]));
  for (const [asked, look] of Object.entries(each ?? {})) {
    const name = asIn(looks, asked);
    if (look === null) looks.delete(name);
    else {
      const { color: colour, words, ...others } = look;
      const before = looks.get(name) ?? plainFigureLook;
      looks.set(name, changed(before, { ...others, colour, words: words && wordsAsked[words] }));
    }
  }
  for (const [asked, width] of Object.entries(widths ?? {})) {
    if (width === null) wide.delete(asIn(wide, asked));
    else wide.set(asIn(wide, asked), width);
  }
  if (looks.size > maxFigureLooks || wide.size > maxFigureLooks) {
    throw new ToolRefusal(
      `A Page has at most ${maxFigureLooks} figures with a ${looks.size > maxFigureLooks ? "look" : "width"} of their own: take one away with null first.`,
    );
  }
  const to: PageFigures = {
    colour: color ?? was.colour,
    standsOut: standsOut === undefined ? was.standsOut : standsOut,
    ...((cards ?? was.cards) ? { cards: true } : {}),
    ...(looks.size > 0 ? { each: [...looks].map(([name, look]) => ({ name, ...look })) } : {}),
    ...(wide.size > 0 ? { widths: [...wide].map(([name, width]) => ({ name, width })) } : {}),
  };
  const isNone = !to.cards && !to.each && !to.widths && isPlain(to, plainParts.figures);
  return isNone ? null : to;
}

/** What a figure is called in there, which a View finds in any case. */
const asIn = (named: ReadonlyMap<string, unknown>, asked: string): string =>
  [...named.keys()].find((its) => fold(its) === fold(asked)) ?? asked;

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

const buttonsForAgent = ({ colour, ...others }: PageButtons) => ({ color: colour, ...others });
const boxForAgent = ({
  colour,
  fill,
  edge,
  words,
  gradient,
  charts,
  buttons,
  ...others
}: BoxLook) => ({
  color: colour,
  ...(gradient ? { gradient: gradient.colours, angle: gradient.angle } : { fill }),
  edge,
  words: words === "coloured" ? "colored" : words,
  ...others,
  ...(charts && { charts: charts.colours }),
  ...(buttons && { buttons: buttonsForAgent(buttons) }),
});
const wordsForAgent = ({ colour, size, weight, ...others }: PageTitleLook) => ({
  color: colour,
  size,
  weight,
  ...others,
});

const tablesForAgent = ({ colour, ...others }: PageTables) => ({ color: colour, ...others });

const byName = (looks: readonly (BoxLook & { name: string })[]) =>
  Object.fromEntries(looks.map(({ name, ...look }) => [name, boxForAgent(look)]));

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

/** The values of a part with those that are given in their place; null takes one away. */
const changed = <Part extends object>(
  before: Part,
  asked: { [Key in keyof Part]?: Part[Key] | null | undefined },
): Part =>
  Object.fromEntries(
    Object.entries({ ...before, ...given(asked) }).filter(([, value]) => value !== null),
  ) as Part;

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
  const { colour, letters, pageTitle, headings, cards, callouts } = style ?? {};
  const { dividers, tables, figures, charts, buttons, looks } = style ?? {};
  const said = {
    ...(colour && { color: colour.main, tint: colour.tint }),
    ...(letters && { font: letters.font, textSize: letters.size }),
    ...(pageTitle && { title: wordsForAgent(pageTitle) }),
    ...(headings && { headings: wordsForAgent(headings) }),
    ...(cards && { cards }),
    ...(callouts && { callouts: boxForAgent(callouts) }),
    ...(dividers && { dividers: { color: dividers.colour, line: dividers.line } }),
    ...(tables && { tables: tablesForAgent(tables) }),
    ...(figures && {
      figures: {
        color: figures.colour,
        standsOut: figures.standsOut,
        ...(figures.cards && { cards: true }),
        ...(figures.each && { each: byName(figures.each) }),
        ...(figures.widths && {
          widths: Object.fromEntries(figures.widths.map(({ name, width }) => [name, width])),
        }),
      },
    }),
    ...(charts && { charts: charts.colours }),
    ...(buttons && { buttons: buttonsForAgent(buttons) }),
    ...(looks && { looks: byName(looks) }),
  };
  return Object.keys(said).length === 0 ? "" : `Its style is ${JSON.stringify(said)}.`;
}
