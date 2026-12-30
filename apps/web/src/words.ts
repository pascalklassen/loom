/** Words that start a line of their own. */
export function capitalized(words: string): string {
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** `text` ending as a sentence does: with a full stop, unless it has its own. */
export function asSentence(text: string): string {
  const trimmed = text.trim();
  return /[.!?…]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/** Words that go on within a sentence, or after a name. */
export const uncapitalized = (words: string): string =>
  words.charAt(0).toLowerCase() + words.slice(1);
