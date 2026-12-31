// What a Page's icon is picked from, emoji and Loom's own icons, each with the words it is
// found by. They are what a screen reader says of it. They are `emoji` and `icons` in
// packages/language.

import { drawnIcon, fold, holdsEvery, searchWords, type IconName } from "@loom/contract";
import { t } from "@loom/language";

/** One to pick: an emoji, or the name of one of Loom's own icons. */
interface Listed<Sign extends string> {
  sign: Sign;
  words: string;
}

/** In the order they are shown. */
const emojiParts = [
  "papers",
  "folders",
  "times",
  "goals",
  "colors",
  "technology",
  "tools",
  "people",
  "faces",
  "places",
  "nature",
  "animals",
  "food",
  "travel",
  "hobbies",
  "things",
] as const;
const iconParts = [
  "papers",
  "lists",
  "times",
  "goals",
  "people",
  "work",
  "money",
  "technology",
  "tools",
  "home",
  "health",
  "nature",
  "food",
  "travel",
  "hobbies",
] as const;

const read = <Sign extends string>(listed: string): readonly Listed<Sign>[] =>
  listed.split("|").map((entry) => {
    const space = entry.indexOf(" ");
    return { sign: entry.slice(0, space) as Sign, words: entry.slice(space + 1) };
  });

/** The list these texts make, read again only once they differ: another language has other words. */
function listOf<Sign extends string>(texts: () => string[]): () => readonly Listed<Sign>[] {
  let last: { listed: string; signs: readonly Listed<Sign>[] } | null = null;
  return () => {
    const listed = texts().join("|");
    if (last?.listed !== listed) last = { listed, signs: read(listed) };
    return last.signs;
  };
}

const allEmoji = listOf<string>(() => emojiParts.map((part) => t(`emoji.${part}`)));
const allIcons = listOf<IconName>(() => iconParts.map((part) => t(`icons.${part}`)));

/** Those whose words hold everything typed, the ones a word of which starts with it first. */
function named<Sign extends string>(
  all: readonly Listed<Sign>[],
  typed: string,
): readonly Listed<Sign>[] {
  const search = fold(typed).trim();
  if (search === "") return all;
  const searched = searchWords(typed);
  const found = all.filter(({ words }) => holdsEvery(words, searched));
  const starts = ({ words }: Listed<Sign>) => ` ${fold(words)}`.includes(` ${search}`);
  return [...found.filter(starts), ...found.filter((each) => !starts(each))];
}

export const emojiNamed = (typed: string) => named(allEmoji(), typed);
export const iconsNamed = (typed: string) => named(allIcons(), typed);

/** An icon where only words can stand: the emoji, or the first of the words of one of Loom's own. */
export function iconInWords(icon: string): string {
  const drawn = drawnIcon(icon);
  if (!drawn) return icon;
  return allIcons()
    .find(({ sign }) => sign === drawn.name)!
    .words.split(" ")[0]!;
}
