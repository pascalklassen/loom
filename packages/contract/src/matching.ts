// What finding in an open Page or chat needs besides the rules of Search
// (search-match.ts): its words may stand in several passages, such as the blocks of
// a Page or the messages of a chat.

import { isLongEnough, marksIn, searchWords, type FoldedText, type Mark } from "./search-match.ts";

/** The words of what was typed, or null when all are so short that they are for names alone. */
export function wordsToFind(typed: string): string[] | null {
  const words = searchWords(typed);
  return words.some(isLongEnough) ? words : null;
}

/**
 * The matches in the passages of one thing, for each passage in its order. Those
 * that hold every word count; where none does but all of them together do, each
 * word counts where it is. Without all words there is none.
 */
export function matchesIn(passages: readonly FoldedText[], words: readonly string[]): Mark[][] {
  const whole = passages.map(({ folded }) => words.every((word) => folded.includes(word)));
  const some =
    !whole.includes(true) &&
    words.every((word) => passages.some(({ folded }) => folded.includes(word)));
  return passages.map((passage, index) => (some || whole[index] ? marksIn(passage, words) : []));
}
