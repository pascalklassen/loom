// How a Page looks, but for its cover, in words: in its history, and in a chat for what
// Claude changed or asks to change.

import {
  partOf,
  wordedParts,
  type LoomToolInput,
  type PageCards,
  type PageColour,
  type PageHeadings,
  type PageLetters,
  type PageStyle,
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

type Said = { colour?: string | undefined; words: (string | undefined | false)[] };

const colourSaid = ({ main, tint }: Partial<PageColour>): Said => ({
  colour: main,
  words: [tint && t(`pages.look.said.tint.${tint}`)],
});
const lettersSaid = ({ font, size }: Partial<PageLetters>): Said => ({
  words: [font && t(`pages.look.said.font.${font}`), size && t(`pages.look.said.size.${size}`)],
});
function headingsSaid({ colour, size, weight, mark }: Partial<PageHeadings>): Said {
  const isOwn = colour?.startsWith("#");
  const named = colour as "theme" | "main" | "quiet" | undefined;
  return {
    colour: isOwn ? colour : undefined,
    words: [
      !isOwn && named && t(`pages.look.said.headingColor.${named}`),
      size && t(`pages.look.said.size.${size}`),
      weight && t(`pages.look.said.weight.${weight}`),
      mark && t(`pages.look.said.mark.${mark}`),
    ],
  };
}
const cardsSaid = ({ on, fill, edge, corners, spacing }: Partial<PageCards>): Said => ({
  words: [
    ...(on ?? []).map((each) => t(`pages.look.said.on.${each}`)),
    fill && t(`pages.look.said.fill.${fill}`),
    edge && t(`pages.look.said.edge.${edge}`),
    corners !== undefined && t("pages.look.said.corners", { pixels: String(corners) }),
    spacing && t(`pages.look.said.spacing.${spacing}`),
  ],
});

/** Of a part that is there, what is as the Theme has it goes without saying. */
const unlessPlain = <Part extends object>(part: Part): Partial<Part> =>
  Object.fromEntries(
    Object.entries(part).filter(([, value]) => !["theme", "normal", "none"].includes(value)),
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
    case "headings":
      return headingsSaid(unlessPlain(to));
    case "cards":
      return cardsSaid(to);
  }
}

const Words = ({ said: { colour, words } }: { said: Said }) => (
  <span>
    {colour && <Colour is={colour} />}
    {[colour && "", ...words].filter((each) => typeof each === "string").join(", ")}
  </span>
);

/** The parts of a look that are there. */
export const partsOf = (style: PageStyle | undefined): StylePart[] =>
  wordedParts.filter((part) => style?.[part]).map((part) => partOf(style, part));

const nothing = (part: WordedPart) =>
  t(part === "cards" ? "pages.look.noCards" : "pages.look.asTheme");

/** One part as it was and as it is; `was` is left out for a Page that is new. */
export function ChangedLook({ was, is }: { was?: StylePart; is: StylePart }) {
  const { part } = is;
  if (part === "cover") return null;
  const [before, now] = [was && saidOf(was), saidOf(is)];
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-row">
      <span className="text-muted-foreground">{t(`pages.look.parts.${part}`)}</span>
      {before && (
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

/** What Claude asks to set, as it gives it: only that is said. */
export function AskedLook({ style }: { style: AskedStyle | null }) {
  if (style === null) return <p>{t("chats.asked.withoutStyle")}</p>;
  const { color, tint, font, textSize, headings, cards } = style;
  const asked: [WordedPart, Said | null | undefined][] = [
    [
      "colour",
      color === null ? null : color || tint ? colourSaid({ main: color, tint }) : undefined,
    ],
    ["letters", font || textSize ? lettersSaid({ font, size: textSize }) : undefined],
    ["headings", headings && headingsSaid({ ...headings, colour: headings.color })],
    ["cards", cards && cardsSaid(cards)],
  ];
  return asked.map(
    ([part, said]) =>
      said !== undefined && (
        <p key={part} className="flex flex-wrap items-center gap-x-2">
          {t(`pages.look.parts.${part}`)} {said ? <Words said={said} /> : nothing(part)}
        </p>
      ),
  );
}
