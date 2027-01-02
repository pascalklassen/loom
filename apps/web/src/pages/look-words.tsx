// How a Page looks, but for its cover, in words: in its history, and in a chat for what
// Claude changed or asks to change.

import {
  partOf,
  wordedParts,
  type LoomToolInput,
  type PageButtons,
  type PageCards,
  type PageColour,
  type PageDividers,
  type PageFigures,
  type PageHeadings,
  type PageLetters,
  type PageStyle,
  type PageTables,
  type PageTitleLook,
  type BoxLook,
  type StylePart,
  type WordedPart,
} from "@loom/contract";
import { t } from "@loom/language";

/** A colour as a dot with its name. */
const Colour = ({ is }: { is: string }) => (
  <span>
    <span
      aria-hidden
      className="mr-1 inline-block size-3 rounded-full border border-foreground/30 align-[-0.125em]"
      style={{ backgroundColor: is }}
    />
    {is}
  </span>
);

/** What is given of it, where null takes one away. */
type Asked<Part> = { [Key in keyof Part]?: Part[Key] | null | undefined };

type Said = { colour?: string | undefined; words: (string | undefined | null | false)[] };

const colourSaid = ({ main, tint }: Partial<PageColour>): Said => ({
  colour: main,
  words: [tint && t(`pages.look.said.tint.${tint}`)],
});
const lettersSaid = ({ font, size }: Partial<PageLetters>): Said => ({
  words: [font && t(`pages.look.said.font.${font}`), size && t(`pages.look.said.size.${size}`)],
});
/** What Claude asks to take away, which is then as it is around it. */
const around = (
  what: keyof Pick<
    BoxLook,
    | "gradient"
    | "corners"
    | "shadow"
    | "spacing"
    | "font"
    | "size"
    | "weight"
    | "align"
    | "charts"
    | "buttons"
  >,
) => t(`pages.look.said.around.${what}`);
/** How words are set. */
const setSaid = ({ font, size, weight, align }: Asked<BoxLook>): Said["words"] => [
  font === null ? around("font") : font && t(`pages.look.said.font.${font}`),
  size === null ? around("size") : size && t(`pages.look.said.size.${size}`),
  weight === null ? around("weight") : weight && t(`pages.look.said.weight.${weight}`),
  align === null ? around("align") : align && t(`pages.look.said.align.${align}`),
];
function titleSaid({ colour, ...others }: Asked<PageTitleLook>): Said {
  const isOwn = colour?.startsWith("#");
  const named = colour as "theme" | "main" | "quiet" | undefined;
  return {
    colour: isOwn ? colour! : undefined,
    words: [!isOwn && named && t(`pages.look.said.headingColor.${named}`), ...setSaid(others)],
  };
}
function headingsSaid({ mark, ...others }: Asked<PageHeadings>): Said {
  const { colour, words } = titleSaid(others);
  return {
    colour,
    words: [...words, mark && t(`pages.look.said.mark.${mark}`)],
  };
}
const cornersSaid = (corners: number | null | undefined) =>
  corners === null
    ? around("corners")
    : corners !== undefined && t("pages.look.said.corners", { pixels: String(corners) });
const shadowSaid = (shadow: BoxLook["shadow"] | null) =>
  shadow === null ? around("shadow") : shadow && t(`pages.look.said.shadow.${shadow}`);
const angleSaid = (angle: number) => t("pages.look.said.angle", { degrees: String(angle) });
/** Where a gradient leads that nobody gave a direction. */
const usualAngle = 135;
const cardsSaid = ({ on, fill, edge, corners, spacing, shadow }: Asked<PageCards>): Said => ({
  words: [
    ...(on ?? []).map((each) => t(`pages.look.said.on.${each}`)),
    fill && t(`pages.look.said.fill.${fill}`),
    edge && t(`pages.look.said.edge.${edge}`),
    cornersSaid(corners),
    spacing && t(`pages.look.said.spacing.${spacing}`),
    shadowSaid(shadow),
  ],
});

/** A colour that may be named: "main color", or a dot of its own. */
const named = (colour: string | undefined): Said => {
  if (colour === undefined) return { words: [] };
  if (colour.startsWith("#")) return { colour, words: [] };
  if (colour === "quiet") return { words: [t("pages.look.said.gray")] };
  return { words: [t(`pages.look.said.headingColor.${colour as "theme" | "main"}`)] };
};
const buttonsSaid = ({ colour, kind, corners }: Asked<PageButtons>): Said => {
  const its = named(colour ?? undefined);
  const how = [kind && t(`pages.look.said.buttonKind.${kind}`), cornersSaid(corners)];
  return { ...its, words: [...its.words, ...how] };
};
/** The same within what is said of a box. */
const buttonsInBox = (buttons: Asked<PageButtons>): string => {
  const { colour, words } = buttonsSaid(buttons);
  return t("pages.look.said.buttons", { how: [colour, ...words].filter(Boolean).join(", ") });
};
function boxSaid({
  colour,
  fill,
  gradient,
  edge,
  words,
  corners,
  shadow,
  spacing,
  charts,
  buttons,
  ...others
}: Omit<Asked<BoxLook>, "buttons"> & {
  buttons?: Asked<PageButtons> | null | undefined;
}): Said {
  const its = named(colour ?? undefined);
  return {
    ...its,
    words: [
      ...its.words,
      gradient === null
        ? around("gradient")
        : gradient && t("pages.look.said.gradient", { colors: gradient.colours.join(" – ") }),
      gradient && gradient.angle !== usualAngle && angleSaid(gradient.angle),
      !gradient && fill && t(`pages.look.said.boxFill.${fill}`),
      edge && edge !== "none"
        ? edge === "side"
          ? t("pages.look.said.side")
          : t(`pages.look.said.edge.${edge}`)
        : undefined,
      words === "coloured" && t("pages.look.said.words"),
      cornersSaid(corners),
      shadowSaid(shadow),
      spacing === null ? around("spacing") : spacing && t(`pages.look.said.spacing.${spacing}`),
      ...setSaid(others),
      charts === null
        ? around("charts")
        : charts && t("pages.look.said.charts", { colors: charts.colours.join(" – ") }),
      buttons === null ? around("buttons") : buttons && buttonsInBox(buttons),
    ],
  };
}
function dividersSaid({ colour, line }: Partial<PageDividers>): Said {
  const its = named(colour);
  return { ...its, words: [...its.words, line && t(`pages.look.said.rule.${line}`)] };
}
function tablesSaid({
  colour,
  fill,
  line,
  rows,
  stripes,
  databases,
}: Omit<Asked<PageTables>, "stripes" | "databases"> & {
  stripes?: boolean | undefined;
  databases?: boolean | undefined;
}): Said {
  const its = named(colour ?? undefined);
  const how = [
    fill && t(`pages.look.said.boxFill.${fill}`),
    line && t(`pages.look.said.under.${line}`),
    rows !== undefined && t(`pages.look.said.rows.${rows ?? "theme"}`),
    stripes !== undefined && t(stripes ? "pages.look.said.stripes" : "pages.look.said.noStripes"),
    databases !== undefined &&
      t(databases ? "pages.look.said.inDatabases" : "pages.look.said.notInDatabases"),
  ];
  return { ...its, words: [...its.words, ...how] };
}
function figuresSaid({
  colour,
  standsOut,
  cards,
  each = [],
  widths = [],
}: Partial<Pick<PageFigures, "colour" | "standsOut">> & {
  cards?: boolean | undefined;
  each?: readonly NamedSaid[];
  widths?: readonly { name: string; width: number | null }[] | undefined;
}): Said {
  const its = named(colour);
  const out =
    standsOut === null
      ? t("pages.look.said.noneStandsOut")
      : standsOut && t("pages.look.said.standsOut", { figure: standsOut });
  const inCards =
    cards !== undefined && t(cards ? "pages.look.said.eachInCard" : "pages.look.said.noneInCard");
  const wide = widths.map(({ name, width }) =>
    width === null
      ? t("pages.look.said.usualWidth", { name })
      : t("pages.look.said.width", { name, width }),
  );
  return {
    ...its,
    words: [...its.words, out || undefined, inCards, ...looksSaid(each).words, ...wide],
  };
}
/** By its name; null for one that is taken away. */
type NamedSaid = readonly [string, Said | null];
const looksSaid = (looks: readonly NamedSaid[]): Said => ({
  words: looks.map(([name, said]) => {
    if (said === null) return t("pages.look.said.noLook", { name });
    const how = [said.colour, ...said.words].filter(Boolean).join(", ");
    return how ? t("pages.look.said.look", { name, how }) : name;
  }),
});

const boxNamed = ({ name, ...look }: BoxLook & { name: string }): NamedSaid => [
  name,
  boxSaid(look),
];

/** Of a part that is there, what is as the Theme has it goes without saying. */
const unlessPlain = <Part extends object>(part: Part): Partial<Part> =>
  Object.fromEntries(
    Object.entries(part).filter(
      ([, value]) => value !== null && !["theme", "normal", "none"].includes(value as string),
    ),
  ) as Partial<Part>;

function saidOf({ part, to }: StylePart): Said | null {
  if (to === null) return null;
  switch (part) {
    case "cover":
      return null;
    case "colour":
      return colourSaid(to);
    case "letters":
      return lettersSaid(unlessPlain(to));
    case "pageTitle":
      return titleSaid(unlessPlain(to));
    case "headings":
      return headingsSaid(unlessPlain(to));
    case "cards":
      return cardsSaid(to);
    case "callouts":
      return boxSaid(to);
    case "dividers":
      return dividersSaid(to);
    case "tables":
      return tablesSaid(to);
    case "figures":
      return figuresSaid({
        ...unlessPlain(to),
        cards: to.cards,
        each: to.each?.map(boxNamed) ?? [],
      });
    case "charts":
      return { words: [to.colours.join(" – ")] };
    case "buttons":
      return buttonsSaid(to);
    case "looks":
      return looksSaid(to.map(boxNamed));
  }
}

const Words = ({ said: { colour, words } }: { said: Said }) => (
  <span>
    {colour && <Colour is={colour} />}
    {[colour && "", ...words].filter((each) => typeof each === "string").join(", ")}
  </span>
);

const saysMore = ({ colour, words }: Said) => Boolean(colour || words.some(Boolean));

/** The parts of a look that are there. */
export const partsOf = (style: PageStyle | undefined): StylePart[] =>
  wordedParts.filter((part) => style?.[part]).map((part) => partOf(style, part));

const nothing = (part: WordedPart) =>
  t(part === "cards" || part === "looks" ? "pages.look.noCards" : "pages.look.asTheme");

/** Those of the looks that aren't in the other list as they are here. */
const onlyIn = (is: StylePart, other: StylePart): StylePart => {
  if (is.part !== "looks" || other.part !== "looks" || !is.to || !other.to) return is;
  const same = new Set(other.to.map((look) => JSON.stringify(look)));
  return { part: "looks", to: is.to.filter((look) => !same.has(JSON.stringify(look))) };
};

/** One part as it was and as it is; `was` is left out for a Page that is new. */
export function ChangedLook({ was, is }: { was?: StylePart; is: StylePart }) {
  const { part } = is;
  if (part === "cover") return null;
  const [before, now] = [was && saidOf(onlyIn(was, is)), saidOf(was ? onlyIn(is, was) : is)];
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-row">
      <span className="text-muted-foreground">{t(`pages.look.parts.${part}`)}</span>
      {before && saysMore(before) && (
        <del className="page-change">
          <Words said={before} />
        </del>
      )}
      {now ? <Words said={now} /> : <span>{nothing(part)}</span>}
    </p>
  );
}

/** What a Version did to a look, part by part. */
export function ChangedLooks({ was, is }: Record<"was" | "is", PageStyle | undefined>) {
  const changed = wordedParts.filter(
    (part) => JSON.stringify(was?.[part]) !== JSON.stringify(is?.[part]),
  );
  if (changed.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 text-row text-muted-foreground">
      <p>{t("pages.look.changed")}</p>
      {changed.map((part) => (
        <ChangedLook key={part} was={partOf(was, part)} is={partOf(is, part)} />
      ))}
    </div>
  );
}

type AskedStyle = NonNullable<LoomToolInput<"edit">["edits"][number]["style"]>;

type AskedFigures = NonNullable<AskedStyle["figures"]>;
type AskedBox = NonNullable<AskedStyle["callouts"]>;
type AskedFigure = NonNullable<NonNullable<AskedFigures["each"]>[string]>;
const askedButtons = ({ color, ...others }: NonNullable<AskedStyle["buttons"]>) => ({
  ...others,
  colour: color,
});
/** All that is asked of a box: what is as the Theme has it too, since it may be another now. */
function askedBox({
  color,
  words,
  edge,
  gradient,
  angle,
  charts,
  buttons,
  ...others
}: AskedBox): Said {
  const { words: said, ...its } = boxSaid({
    ...others,
    gradient: gradient && { colours: gradient, angle: usualAngle },
    charts: charts && { colours: charts },
    buttons: buttons && askedButtons(buttons),
    edge,
    colour: color,
    words: words === "colored" ? "coloured" : words,
  });
  return {
    ...its,
    words: [
      ...said,
      angle !== undefined && angleSaid(angle),
      edge === "none" && t("pages.look.said.edge.none"),
      words === "theme" && t("pages.look.said.wordsOfTheme"),
    ],
  };
}
const eachAsked = (looks: Record<string, AskedBox | AskedFigure | null>): NamedSaid[] =>
  Object.entries(looks).map(([name, look]) => [name, look && askedBox(look)]);

function askedColour({ color, tint }: Pick<AskedStyle, "color" | "tint">): Said | null {
  if (color !== null) return colourSaid({ main: color, tint });
  if (tint === undefined) return null;
  return { words: [t("pages.look.said.headingColor.theme"), ...colourSaid({ tint }).words] };
}

/** The parts of a look Claude asks to set, in words; null for one that is taken away. */
export type AskedLook = readonly { part: WordedPart; said: Said | null }[];

/** What Claude asks to set, as it gives it: only that is said. */
export function askedLook(style: AskedStyle): AskedLook {
  const { color, tint, font, textSize, title, headings, cards } = style;
  const { callouts, dividers, tables, figures, charts, buttons, looks } = style;
  const asked: Record<WordedPart, Said | null | undefined> = {
    colour: color === undefined && tint === undefined ? undefined : askedColour({ color, tint }),
    letters: font || textSize ? lettersSaid({ font, size: textSize }) : undefined,
    pageTitle: title && titleSaid({ ...title, colour: title.color }),
    headings: headings && headingsSaid({ ...headings, colour: headings.color }),
    cards: cards && cardsSaid(cards),
    callouts: callouts && askedBox(callouts),
    dividers: dividers && dividersSaid({ ...dividers, colour: dividers.color }),
    tables: tables && tablesSaid({ ...tables, colour: tables.color }),
    figures:
      figures &&
      figuresSaid({
        ...figures,
        colour: figures.color,
        each: eachAsked(figures.each ?? {}),
        widths: Object.entries(figures.widths ?? {}).map(([name, width]) => ({ name, width })),
      }),
    charts: charts && { words: [charts.join(" – ")] },
    buttons: buttons && buttonsSaid(askedButtons(buttons)),
    looks: looks && looksSaid(eachAsked(looks)),
  };
  return wordedParts.flatMap((part) => {
    const said = asked[part];
    return said === undefined ? [] : { part, said };
  });
}

export function LookAsked({ look }: { look: AskedLook }) {
  return look.map(({ part, said }) => (
    <p key={part} className="flex flex-wrap items-center gap-x-2">
      {t(`pages.look.parts.${part}`)} {said ? <Words said={said} /> : nothing(part)}
    </p>
  ));
}
