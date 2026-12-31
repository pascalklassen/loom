// What Search takes for a match (https://github.com/pascalklassen/loom/issues/40):
// parts of words, whatever their capitals and accents, every word in any order, words
// in quotes only as they stand together, and a slip in a name forgiven. The one place that says so: Search asks it on the
// server and marks what it found with it in a window, and so do Find in an open
// Page or chat, Claude's Find, "Move to…" and the emoji's search.

/** Where a match is in a text: the characters from `start` up to `end`. */
export interface Mark {
  start: number;
  end: number;
}

/** Fewer letters than this are found in names, and in a text only beside a longer word. */
export const lettersForText = 3;

// What no decomposition brings to its plain letters.
const plainLetters: Record<string, string> = {
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  đ: "d",
  ł: "l",
  ı: "i",
  ς: "σ",
  "’": "'",
  "‘": "'",
  "“": '"',
  "”": '"',
  "„": '"',
};
const withoutPlain = new RegExp(`[${Object.keys(plainLetters).join("")}]`, "g");
const onlyPlain = /^[\0-\x7f]*$/;

/** A text as it is compared: small letters without accents, ß as ss. Its lines stay. */
export function fold(text: string): string {
  const small = text.toLowerCase();
  if (onlyPlain.test(small)) return small;
  return small
    .normalize("NFKD")
    .replaceAll(/\p{M}/gu, "")
    .replaceAll(withoutPlain, (letter) => plainLetters[letter]!);
}

// A quote that isn't closed yet holds all that follows: it is still being typed.
const quotedOrNot = /"([^"]*)(?:"|$)|\S+/g;

/**
 * The words of what was typed, folded, each once; what stands in quotes, of any
 * kind, is one word with its spaces. Everything here takes these.
 */
export function searchWords(typed: string): string[] {
  const words = [...fold(typed).matchAll(quotedOrNot)].map(([word, quoted]) =>
    (quoted ?? word).trim().replaceAll(/\s+/g, " "),
  );
  return [...new Set(words.filter(Boolean))];
}

/** Whether a word is long enough to be looked for in texts. */
export function isLongEnough(word: string): boolean {
  // Counted as the index counts: by characters, not by halves of an emoji.
  return [...word].length >= lettersForText;
}

/** Whether a text, or a few names a line each, holds every word; without words, any does. */
export function holdsEvery(text: string, words: readonly string[]): boolean {
  const folded = fold(text);
  return words.every((word) => folded.includes(word));
}

/** A folded text, and which character of the original each of its own comes from. */
export interface FoldedText {
  text: string;
  folded: string;
  at: (index: number) => number;
}

/** For a text that is looked in again and again: `marksIn` takes it as it is. */
export function foldText(text: string): FoldedText {
  const whole = fold(text);
  if (whole.length === text.length && onlyPlain.test(text)) {
    return { text, folded: whole, at: (index) => index };
  }
  let folded = "";
  const places: number[] = [];
  let at = 0;
  for (const letter of text) {
    const each = fold(letter);
    for (let index = 0; index < each.length; index += 1) places.push(at);
    folded += each;
    at += letter.length;
  }
  return { text, folded, at: (index) => places[index] ?? text.length };
}

/** Every place the words are in a text, in order; those that touch or overlap are one. */
export function marksIn(
  text: string | FoldedText,
  words: readonly string[],
  { typos = false }: { typos?: boolean } = {},
): Mark[] {
  const { folded, at } = typeof text === "string" ? foldText(text) : text;
  const found: Mark[] = [];
  for (const word of words) {
    let start = folded.indexOf(word);
    if (start === -1 && typos) {
      const slip = slipIn(folded, word);
      if (slip) found.push(slip);
    }
    for (; start !== -1; start = folded.indexOf(word, start + word.length)) {
      found.push({ start, end: start + word.length });
    }
  }
  const marks: Mark[] = [];
  for (const each of found.toSorted((a, b) => a.start - b.start || b.end - a.end)) {
    // Up to the next letter, so an accent of its own, or both of ß's, are in it.
    let end = each.end;
    while (end < folded.length && at(end) === at(each.end - 1)) end += 1;
    const mark = { start: at(each.start), end: at(end) };
    const last = marks.at(-1);
    if (last && mark.start < last.end) last.end = Math.max(last.end, mark.end);
    else marks.push(mark);
  }
  return marks;
}

/** What a thing is called, and the Project it is in; null for a Project itself. */
export interface Named {
  name: string;
  project: string | null;
}

/**
 * Whether a name holds every word, or does but for slips; null when it doesn't.
 * The Project's name may hold some of them, not all: else a Project's name would
 * find everything in it.
 */
export function matchName(named: Named, words: readonly string[]): "name" | "typo" | null {
  const name = fold(named.name);
  const project = named.project === null ? "" : fold(named.project);
  let slips = false;
  let own = false;
  for (const word of words) {
    if (name.includes(word)) own = true;
    else if (!project.includes(word)) {
      slips = true;
      if (slipIn(name, word)) own = true;
      else if (!slipIn(project, word)) return null;
    }
  }
  if (!own) return null;
  return slips ? "typo" : "name";
}

/** How many slips a word may have. A short one with a slip is another word, and a phrase is meant as it is. */
const slipsIn = (word: string) =>
  word.length < 5 || word.includes(" ") ? 0 : word.length < 9 ? 1 : 2;

/**
 * Where a folded text holds a word but for a few slips (a letter missing, too
 * many, another one, or two swapped); null where it doesn't. The first letter
 * has to be right: few slip there, and it keeps other words out.
 */
function slipIn(text: string, word: string): Mark | null {
  const allowed = slipsIn(word);
  if (allowed === 0) return null;
  let best: (Mark & { slips: number }) | null = null;
  for (
    let start = text.indexOf(word[0]!);
    start !== -1;
    start = text.indexOf(word[0]!, start + 1)
  ) {
    const meant = text.slice(start, start + word.length + allowed);
    // How many slips lead from the word's first letters to the first ones here.
    let before: number[] = [];
    let row = Array.from({ length: meant.length + 1 }, (_, index) => index);
    for (let i = 1; i <= word.length; i += 1) {
      const next = [i];
      for (let j = 1; j <= meant.length; j += 1) {
        let slips = Math.min(
          row[j]! + 1,
          next[j - 1]! + 1,
          row[j - 1]! + (word[i - 1] === meant[j - 1] ? 0 : 1),
        );
        if (i > 1 && j > 1 && word[i - 1] === meant[j - 2] && word[i - 2] === meant[j - 1]) {
          slips = Math.min(slips, before[j - 2]! + 1);
        }
        next.push(slips);
      }
      before = row;
      row = next;
    }
    for (const [length, slips] of row.entries()) {
      if (slips > allowed) continue;
      const off = Math.abs(length - word.length);
      const bestOff = best ? Math.abs(best.end - best.start - word.length) : 0;
      if (!best || slips < best.slips || (slips === best.slips && off < bestOff)) {
        best = { start, end: start + length, slips };
      }
    }
  }
  return best && { start: best.start, end: best.end };
}

/** One line of a text that a search found. */
export interface Passage {
  /** Which of the texts it is in. */
  text: number;
  /** Where its line starts in that text. */
  start: number;
  line: string;
  /** Every match in the line. */
  marks: Mark[];
  /** Where in the line most of the words are close together: what to bring into sight. */
  from: number;
}

/**
 * The passage a search leads to in some texts, in their order: the first line
 * with the most of the words. The same texts and words always give the same one,
 * so who opens it finds the one that was shown.
 */
export function passageIn(texts: readonly string[], words: readonly string[]): Passage | null {
  let best: { text: number; line: number; count: number } | null = null;
  search: for (const [text, each] of texts.entries()) {
    const folded = fold(each);
    if (!words.some((word) => folded.includes(word))) continue;
    for (const [line, whole] of folded.split("\n").entries()) {
      const count = words.filter((word) => whole.includes(word)).length;
      if (count <= (best?.count ?? 0)) continue;
      best = { text, line, count };
      if (count === words.length) break search;
    }
  }
  if (!best) return null;
  const lines = texts[best.text]!.split("\n");
  const line = lines[best.line]!;
  const marks = marksIn(line, words);
  return {
    text: best.text,
    start: lines.slice(0, best.line).reduce((sum, { length }) => sum + length + 1, 0),
    line,
    marks,
    from: closest(line, marks),
  };
}

/** How much of a line shows, and how much of that before the match. */
const shownLetters = 140;
const shownBefore = 24;

/** The start of the stretch that holds the most different matches. */
function closest(line: string, marks: readonly Mark[]): number {
  let best = { from: marks[0]?.start ?? 0, count: 0 };
  for (const { start } of marks) {
    const near = marks.filter(
      (mark) => mark.start >= start && mark.end <= start + shownLetters / 2,
    );
    const count = new Set(near.map((mark) => fold(line.slice(mark.start, mark.end)))).size;
    if (count > best.count) best = { from: start, count };
  }
  return best.from;
}

/** A passage as one line to show: cut to the words around its match, with "…" where it is. */
export function excerptOf({ line, from }: Passage): string {
  const wholeWord = (at: number) => {
    const space = line.indexOf(" ", at);
    return space === -1 || space >= from ? at : space + 1;
  };
  const start = from <= shownBefore * 1.5 ? 0 : wholeWord(from - shownBefore);
  const end = start + shownLetters;
  const cut = line.lastIndexOf(" ", end);
  const shown = line.length <= end ? line.slice(start) : line.slice(start, cut > from ? cut : end);
  return `${start > 0 ? "…" : ""}${shown.trim()}${line.length > end ? "…" : ""}`;
}

/** What Markdown says without its signs, line by line, as it reads once it is drawn. */
export function plainText(markdown: string): string {
  return markdown
    .split("\n")
    .map((line) =>
      line
        // A fence, and the line under a table's head.
        .replace(/^\s*(?:```|~~~).*$/, "")
        .replace(/^[\s|:-]*\|[\s|:-]*$/, "")
        .replace(/^\s*(?:>\s?|#{1,6}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?)*/, "")
        .replaceAll(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replaceAll(/(\*{1,3}|~~)(?=\S)(.*?\S)\1/g, "$2")
        .replaceAll(/`+/g, "")
        .replace(/^\|\s*/, "")
        .replace(/\s*\|\s*$/, "")
        .replaceAll(/ \| /g, "  "),
    )
    .join("\n");
}
