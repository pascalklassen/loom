// How Loom matches text to what the person types: parts of words, whatever the
// capitals, umlauts and ß, and every word somewhere, in any order. Finding in an
// open Page or chat uses it, and Search is to.

/** Where something is in a text: from the letter at `from` up to the one at `to`. */
export interface Place {
  from: number;
  to: number;
}

/** A text as it is compared: plain small letters, and where each one is in the text. */
export interface FoldedText {
  text: string;
  /** The same text with "übergabe" as "ubergabe", and "Straße" as "strasse". */
  folded: string;
  /** For each letter of `folded`, where the one it stands for starts in `text`; at its end, the text's. */
  starts: readonly number[];
}

/** What was typed, as words to look for. */
export interface TypedWords {
  all: readonly string[];
  /** Those long enough to be a match by themselves; the others only have to be there. */
  long: readonly string[];
}

/** A shorter word is looked for in names alone: in a text it is nearly everywhere. */
const shortestInText = 3;

const accents = /[\u0300-\u036f]/g;

/** One letter, small and without its accents: "é" is "e", and "ß" is "ss". */
function foldLetter(letter: string): string {
  const small = letter.toLowerCase();
  if (small === "ß") return "ss";
  const apart = small.normalize("NFD");
  const plain = apart.replaceAll(accents, "");
  return plain === apart ? small : plain;
}

export function foldText(text: string): FoldedText {
  let folded = "";
  const starts: number[] = [];
  let at = 0;
  for (const letter of text) {
    const plain = letter < "\u0080" ? letter.toLowerCase() : foldLetter(letter);
    for (let i = 0; i < plain.length; i++) starts.push(at);
    folded += plain;
    at += letter.length;
  }
  starts.push(at);
  return { text, folded, starts };
}

/** The words of what was typed, or null when all are so short that they are for names alone. */
export function typedWords(typed: string): TypedWords | null {
  const all = [...new Set(foldText(typed).folded.split(/\s+/).filter(Boolean))];
  const long = all.filter((word) => [...word].length >= shortestInText);
  return long.length === 0 ? null : { all, long };
}

/**
 * The matches in the passages of one thing, such as a Page's blocks, for each
 * passage in its order. Those that hold every word count; where none does but all
 * of them together do, each word counts where it is. Without all words there is none.
 */
export function matchesIn(passages: readonly FoldedText[], words: TypedWords): Place[][] {
  const holds = (word: string) => (passage: FoldedText) => passage.folded.includes(word);
  const whole = passages.map((passage) => words.all.every((word) => holds(word)(passage)));
  const some = !whole.includes(true) && words.all.every((word) => passages.some(holds(word)));
  return passages.map((passage, index) => (some || whole[index] ? placesOf(passage, words) : []));
}

/**
 * Where any of the words is in a text. Words that overlap, or stand side by side
 * as in a phrase, are one place.
 */
export function placesOf({ text, folded, starts }: FoldedText, words: TypedWords): Place[] {
  const places: (Place & { words: Set<string> })[] = [];
  for (const word of words.all) {
    for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + word.length)) {
      let end = at + word.length;
      // Half a ß is the whole of it, and an accent of its own belongs to its letter.
      while (end < folded.length && starts[end] === starts[end - 1]) end++;
      places.push({ from: starts[at]!, to: starts[end]!, words: new Set([word]) });
    }
  }
  places.sort((a, b) => a.from - b.from || b.to - a.to);
  const joined: typeof places = [];
  for (const place of places) {
    const last = joined.at(-1);
    const [word] = place.words as Set<string>;
    const phrase = () =>
      last && !last.words.has(word!) && /^\s+$/.test(text.slice(last.to, place.from));
    if (last && (place.from < last.to || phrase())) {
      last.to = Math.max(last.to, place.to);
      last.words.add(word!);
    } else joined.push(place);
  }
  return joined
    .filter((place) => words.long.some((word) => place.words.has(word)))
    .map(({ from, to }) => ({ from, to }));
}
