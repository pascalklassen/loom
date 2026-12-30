// Names for files and folders, made of what the person calls things. A title can say
// anything; the name made of it is one every system takes, leads nowhere, and is there
// once in its folder. Windows is the strictest, and a folder written on Linux may be
// read there, so its rules hold everywhere.

import { t } from "@loom/language";
/** Of one name, in what JavaScript counts, before an ending and a number. */
const longestName = 70;
/** And in bytes, with its ending: Linux takes 255, a number and " (unfinished)" included. */
const longestInBytes = 210;

/**
 * Windows' programs take 260 characters for a whole path. A folder deeper than this in
 * an export takes no folders any more (layout.ts), which leaves some for where it lies.
 */
export const longestFolder = 110;

/** Names Windows keeps for devices, with any ending. */
const device = /^(con|prn|aux|nul|conin\$|conout\$|clock\$|(?:com|lpt)[0-9¹²³])(?=\.|$)/i;

/** Marks that turn the direction of writing around, so that a name reads as another. */
const turning = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu;

/** `text` as a name, what one without a title is called when nothing is left of it. `ending` is what follows it. */
export function nameFrom(text: string, ending = ""): string {
  const plain = text
    // A title is short; what lies behind this could never show.
    .slice(0, 1000)
    .toWellFormed()
    .normalize("NFC")
    .replaceAll(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ")
    .replaceAll(turning, "")
    // "../../notes" is "notes".
    .replace(/^[\s./\\:|]+/, "")
    .replaceAll('"', "'")
    .replaceAll(/[?*<>]/g, "")
    .replaceAll(/[:/\\|]/g, "-");
  const name = trimmed(cut(trimmed(plain), longestInBytes - Buffer.byteLength(ending)));
  return name.replace(device, "$1_") || t("common.untitled");
}

/** A dot at the start hides a file, one at the end is dropped by Windows, and dots alone lead elsewhere. */
const trimmed = (name: string): string =>
  name.replaceAll(/\s+/g, " ").replaceAll(/^[\s.]+|[\s.]+$/g, "");

const letters = new Intl.Segmenter("en", { granularity: "grapheme" });

/** The start of a name, no sign of it cut in two. */
function cut(name: string, bytes: number): string {
  const fits = (start: string) => start.length <= longestName && Buffer.byteLength(start) <= bytes;
  if (fits(name)) return name;
  let kept = "";
  for (const { segment } of letters.segment(name)) {
    if (!fits(kept + segment)) break;
    kept += segment;
  }
  return kept;
}

/** A file's own name, taken apart: its ending says what opens it, so it stays. */
export function fileNameFrom(name: string): { base: string; ending: string } {
  const [ending = ""] = /\.[\p{L}\p{N}_-]{1,16}$/u.exec(name.trim()) ?? [];
  return {
    base: nameFrom(name.trim().slice(0, name.trim().length - ending.length), ending),
    ending,
  };
}

/** What two names have in common that some system takes for the same. */
const key = (name: string): string => name.normalize("NFC").toUpperCase().toLowerCase();

/** The names in one folder. */
export class Names {
  readonly #taken = new Set<string>();
  /** The next number to try for a name: a thousand rows may be "Untitled". */
  readonly #next = new Map<string, number>();

  constructor(taken: readonly string[] = []) {
    for (const name of taken) this.#taken.add(key(name));
  }

  /**
   * The name, or with a number behind it the first one that is free with each of the
   * endings. From then on none of them is.
   */
  take(name: string, endings: readonly string[]): string {
    for (let count = this.#next.get(key(name)) ?? 1; ; count += 1) {
      const free = numbered(name, count);
      const all = endings.map((ending) => key(free + ending));
      if (all.some((each) => this.#taken.has(each))) continue;
      for (const each of all) this.#taken.add(each);
      this.#next.set(key(name), count + 1);
      return free;
    }
  }
}

/** "Garden", "Garden 2", "Garden 3". */
export const numbered = (name: string, count: number): string =>
  count === 1 ? name : `${name} ${count}`;
