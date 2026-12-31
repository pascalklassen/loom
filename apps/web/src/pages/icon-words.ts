// What a Page's icon is picked from, emoji and Loom's own icons, in sections, each one with
// what it is called and the words it is found by. The emoji are here; Loom's own, which are
// many, are in icon-list.ts, loaded once somebody picks one.

import { fold, searchWords } from "@loom/contract";
import { t } from "@loom/language";

/** One to pick. */
export interface Listed {
  /** The emoji, or the name of one of Loom's own icons. */
  sign: string;
  /** What a screen reader says of it. */
  called: string;
  /** Both folded, to search in: what it is called, and what else finds it, a space before each word. */
  name: string;
  others: string;
  /** Where it stands in its section, as a share, where the ones used the most come first. */
  after?: number;
}

export interface Section {
  key: string;
  name: string;
  /** Which of Loom's own icons stands for it. */
  sign: string;
  listed: readonly Listed[];
}

export const toList = (sign: string, called: string, others: readonly string[] = []): Listed => ({
  sign,
  called,
  name: ` ${fold(called)}`,
  others: ` ${fold(others.join(" "))}`,
});

/** In the order they are shown, each with its sign. */
const emojiParts = {
  papers: "description",
  folders: "folder",
  times: "schedule",
  goals: "flag",
  colors: "favorite",
  technology: "computer",
  tools: "build",
  people: "person",
  faces: "sentiment_satisfied",
  places: "apartment",
  nature: "eco",
  animals: "pets",
  food: "restaurant",
  travel: "flight",
  hobbies: "sports_soccer",
  things: "featured_seasonal_and_gifts",
} as const;

let last: { listed: string; sections: readonly Section[] } | null = null;

/** The same until another language is spoken, which has other words. */
export function emojiSections(): readonly Section[] {
  const listed = t("emoji.papers");
  if (last?.listed !== listed) {
    const parts = Object.keys(emojiParts) as (keyof typeof emojiParts)[];
    last = { listed, sections: parts.map(emojiSection) };
  }
  return last.sections;
}

const emojiSection = (part: keyof typeof emojiParts): Section => ({
  key: part,
  name: t(`emojiParts.${part}`),
  sign: emojiParts[part],
  listed: t(`emoji.${part}`)
    .split("|")
    .map((entry) => {
      const space = entry.indexOf(" ");
      return toList(entry.slice(0, space), entry.slice(space + 1));
    }),
});

/**
 * Those that everything typed finds: a word anywhere in what they are called, or the start
 * of another of their words. First those that are called so, then those with a word that
 * starts so, and among each the ones used the most, where that is known.
 */
export function named(sections: readonly Section[], typed: string): Listed[] {
  const search = ` ${fold(typed).trim()}`;
  const searched = searchWords(typed);
  const rank = ({ name, others }: Listed) => {
    if (name === search) return 0;
    if (name.startsWith(search)) return 1;
    if (name.includes(search)) return 2;
    return others.includes(search) ? 3 : 4;
  };
  return sections
    .flatMap(({ listed }) => listed)
    .filter(({ name, others }) =>
      searched.every((word) => name.includes(word) || others.includes(` ${word}`)),
    )
    .map((each) => ({ each, rank: rank(each) }))
    .toSorted(
      (one, other) => one.rank - other.rank || (one.each.after ?? 0) - (other.each.after ?? 0),
    )
    .map(({ each }) => each);
}
