// A long text in parts, as Claude's Read gives it: a Page's, a file's, and a PDF's,
// which is kept in the same parts. A Database's table goes by whole rows (tools/read.ts).

/**
 * The most characters of a text in one answer. Claude Code puts an answer of more
 * than 25,000 tokens into a file of its own, outside Loom, and a character is at
 * most about one token.
 */
export const partLength = 20_000;

/** Cuts a long text where a block ends, or a line, or a word, whichever the part still has. */
export function inParts(text: string): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > partLength) {
    const cut =
      ["\n\n", "\n", " "]
        .map((end) => rest.lastIndexOf(end, partLength))
        // Not so early that a part is hardly one.
        .find((at) => at > partLength / 2) ?? wholeCharacters(rest, partLength);
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^(?:\n+| )/, "");
  }
  return [...parts, rest];
}

/** The same place in a text, or the one before it where that would halve an emoji. */
const wholeCharacters = (text: string, at: number): number =>
  /[\uD800-\uDBFF]/.test(text[at - 1]!) ? at - 1 : at;
