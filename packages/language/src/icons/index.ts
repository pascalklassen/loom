// What Loom's icons are called and the words they are found by, in the language that is spoken.
// They are apart from the other texts, as they are many and only who picks an icon needs them
// (docs/adr/0013-texts-by-name-in-two-files.md).

import { spoken } from "../texts.ts";
import { englishWords } from "./english.ts";
import { germanFinds, germanWords } from "./german.ts";
import { materialWords } from "./material-words.ts";

export interface IconWords {
  /** What it is called: "arrow down", "Pfeil unten". */
  called: string;
  /** What else it is found by, in English too whatever is spoken. */
  others: string[];
}

/** "bell=ring,alarm" in each line. */
const read = (lines: string): Map<string, string[]> =>
  new Map(
    lines
      .trim()
      .split("\n")
      .map((line) => {
        const at = line.indexOf("=");
        return [
          line.slice(0, at),
          line
            .slice(at + 1)
            .split(",")
            .filter(Boolean),
        ];
      }),
  );

const german = read(germanWords);
const finds = read(germanFinds);
const material = read(materialWords);
const english = read(englishWords);

/** The pieces of a name that have German words, each the longest there is, and what is left between them. */
export function germanPieces(name: string): { piece: string; words: string[] | null }[] {
  const parts = name.split(/[_-]/);
  const pieces: { piece: string; words: string[] | null }[] = [];
  for (let from = 0; from < parts.length;) {
    let to = parts.length;
    while (to > from + 1 && !german.has(parts.slice(from, to).join("-"))) to--;
    const piece = parts.slice(from, to).join("-");
    pieces.push({ piece, words: german.get(piece) ?? null });
    from = to;
  }
  return pieces;
}

/** By an icon's name, as the contract has it. */
export function iconWords(name: string): IconWords {
  const plain = name.replaceAll(/[_-]/g, " ");
  const others = [...(material.get(name) ?? []), ...(english.get(name) ?? [])];
  if (spoken() !== "de-DE") return { called: plain, others };
  const pieces = germanPieces(name);
  const called = pieces
    .map(({ piece, words }) => words?.[0] ?? (piece.length === 1 ? piece.toUpperCase() : piece))
    .join(" ");
  const inGerman = others.flatMap(
    (word) => finds.get(word) ?? german.get(word.replaceAll(" ", "-")) ?? [],
  );
  return {
    called: `${called[0]!.toUpperCase()}${called.slice(1)}`,
    others: [
      ...pieces.flatMap(({ words }) => words?.slice(1) ?? []),
      plain,
      ...others,
      ...inGerman,
    ],
  };
}
