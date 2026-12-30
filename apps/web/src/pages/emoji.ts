// The emoji a Page's icon is picked from, each with the words it is found by. The
// first word is its name to a screen reader. They are `emoji` in packages/language.

import { fold, holdsEvery, searchWords } from "@loom/contract";
import { t } from "@loom/language";

export interface Emoji {
  sign: string;
  words: string;
}

/** In the order they are shown. */
const parts = [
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

const read = (listed: string): readonly Emoji[] =>
  listed.split("|").map((entry) => {
    const space = entry.indexOf(" ");
    return { sign: entry.slice(0, space), words: entry.slice(space + 1) };
  });

/** As last read, and what from: another language has other words. */
let last: { listed: string; emoji: readonly Emoji[] } | null = null;

function allEmoji(): readonly Emoji[] {
  const listed = parts.map((part) => t(`emoji.${part}`)).join("|");
  if (last?.listed !== listed) last = { listed, emoji: read(listed) };
  return last.emoji;
}

/** The emoji whose words hold everything typed, those a word of which starts with it first. */
export function emojiNamed(typed: string): readonly Emoji[] {
  const emoji = allEmoji();
  const search = fold(typed).trim();
  if (search === "") return emoji;
  const searched = searchWords(typed);
  const found = emoji.filter(({ words }) => holdsEvery(words, searched));
  const starts = ({ words }: Emoji) => ` ${words}`.includes(` ${search}`);
  return [...found.filter(starts), ...found.filter((each) => !starts(each))];
}
