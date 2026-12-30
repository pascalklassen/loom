// TEXT: a number or a date written out as a pattern says, in Excel's letters:
// "0.00", "#,##0", "dd.mm.yyyy", "[$-de-DE]mmmm yyyy". A pattern always has Excel's English
// signs; the language it names decides what is written for them: 1.234,50 in German.

import { dayOf, Failed } from "./values.ts";

/** What a pattern makes of a value; or what is wrong with the pattern, in a sentence. */
export type Pattern =
  | { write: (value: number) => string; trouble?: undefined }
  | { trouble: string; write?: undefined };

const known = new Map<string, Pattern>();
/** Read once each: a list has the same one for all its values. */
export function patternOf(written: string, of: "number" | "date"): Pattern {
  const key = `${of} ${written}`;
  let pattern = known.get(key);
  if (!pattern) {
    pattern = read(written, of);
    if (known.size > 500) known.clear();
    known.set(key, pattern);
  }
  return pattern;
}

function read(written: string, of: "number" | "date"): Pattern {
  if (written.length > longest) {
    return { trouble: `A pattern can have up to ${longest} characters.` };
  }
  const pieces = piecesOf(written);
  if ("trouble" in pieces) return pieces;
  return of === "date" ? dates(pieces) : numbers(pieces);
}
/** Excel's own limit. */
const longest = 255;

/** Letters that stand for themselves, or a sign of the pattern. */
type Piece = { is: "plain"; text: string } | { is: "sign"; sign: string };
interface Pieces {
  pieces: Piece[];
  /** Whose names the months and days have, and whose signs a number. */
  language: string;
}

/** Excel's numbers for languages, which files and guides still have: [$-407] is [$-de-DE]. */
const languages: Record<string, string> = {
  "401": "ar-SA",
  "402": "bg-BG",
  "403": "ca-ES",
  "404": "zh-TW",
  "405": "cs-CZ",
  "406": "da-DK",
  "407": "de-DE",
  "408": "el-GR",
  "409": "en-US",
  "40a": "es-ES",
  "40b": "fi-FI",
  "40c": "fr-FR",
  "40d": "he-IL",
  "40e": "hu-HU",
  "410": "it-IT",
  "411": "ja-JP",
  "412": "ko-KR",
  "413": "nl-NL",
  "414": "nb-NO",
  "415": "pl-PL",
  "416": "pt-BR",
  "418": "ro-RO",
  "419": "ru-RU",
  "41a": "hr-HR",
  "41b": "sk-SK",
  "41d": "sv-SE",
  "41f": "tr-TR",
  "422": "uk-UA",
  "424": "sl-SI",
  "804": "zh-CN",
  "807": "de-CH",
  "809": "en-GB",
  "80a": "es-MX",
  "816": "pt-PT",
  c07: "de-AT",
  c0a: "es-ES",
  c0c: "fr-CA",
};
function languageNamed(name: string): string | undefined {
  const wanted = languages[name.toLowerCase().replace(/^0+/, "")] ?? name;
  try {
    return Intl.DateTimeFormat.supportedLocalesOf(wanted)[0];
  } catch {
    return undefined;
  }
}

function piecesOf(written: string): Pieces | { trouble: string } {
  const pieces: Piece[] = [];
  let language = "en";
  const letters = Array.from(written);
  for (let at = 0; at < letters.length; at += 1) {
    const letter = letters[at]!;
    if (letter === '"') {
      const end = letters.indexOf('"', at + 1);
      if (end < 0) return { trouble: "A text in this pattern has no quote at its end." };
      pieces.push({ is: "plain", text: letters.slice(at + 1, end).join("") });
      at = end;
    } else if (letter === "\\") {
      at += 1;
      pieces.push({ is: "plain", text: letters[at] ?? "" });
    } else if (letter === "[") {
      const end = letters.indexOf("]", at + 1);
      const inside = letters.slice(at + 1, end < 0 ? undefined : end).join("");
      // [$€-de-DE] is a sign to write and a language, and either can be missing.
      const parts = end < 0 ? null : /^\$([^-]*)(?:-(.+))?$/.exec(inside);
      if (!parts) {
        return {
          trouble: `[${inside}] means nothing in a pattern. A language is written [$-de-DE].`,
        };
      }
      const named = parts[2] === undefined ? language : languageNamed(parts[2]);
      if (named === undefined) return { trouble: `There is no language called ${parts[2]}.` };
      language = named;
      pieces.push({ is: "plain", text: parts[1]! });
      at = end;
    } else pieces.push({ is: "sign", sign: letter });
  }
  return { pieces, language };
}

/** What stands for itself without quotes. Other letters are more likely a sign of another program. */
const isPlain = (sign: string) => !/[\p{L}\p{M}*_?@]/u.test(sign);

// ---------------------------------------------------------------- dates

function dates({ pieces, language }: Pieces): Pattern {
  const parts: ((day: number) => string)[] = [];
  for (let at = 0; at < pieces.length; at += 1) {
    const piece = pieces[at]!;
    if (piece.is === "plain") {
      parts.push(() => piece.text);
      continue;
    }
    const letter = piece.sign.toLowerCase();
    if (letter !== "d" && letter !== "m" && letter !== "y") {
      if (!isPlain(piece.sign) || /[0#;]/.test(piece.sign)) {
        return {
          trouble: `“${piece.sign}” means nothing in the pattern of a date. d is its day, m its month and y its year, as in "dd.mm.yyyy", "ddd d mmm" or "mmmm yyyy". Other words go in quotes.`,
        };
      }
      parts.push(() => piece.sign);
      continue;
    }
    let count = 1;
    for (; isLetter(pieces[at + 1], letter); at += 1) count += 1;
    parts.push(datePart(letter, count, language));
  }
  return { write: (day) => parts.map((part) => part(day)).join("") };
}
const isLetter = (piece: Piece | undefined, letter: string) =>
  piece?.is === "sign" && piece.sign.toLowerCase() === letter;

const padded = (part: number, length: number) => String(part).padStart(length, "0");
function datePart(letter: "d" | "m" | "y", count: number, language: string) {
  if (letter === "y") {
    return count > 2
      ? (day: number) => padded(dayOf(day).year, 4)
      : (day: number) => padded(dayOf(day).year % 100, 2);
  }
  const of = letter === "d" ? "day" : "month";
  if (count < 3) return (day: number) => padded(dayOf(day)[of], count);
  const name = new Intl.DateTimeFormat(language, {
    [letter === "d" ? "weekday" : "month"]: count === 3 ? "short" : "long",
    timeZone: "UTC",
    calendar: "gregory",
  });
  const named = (day: number) => name.format(day * 86_400_000);
  // Five are the month's first letter.
  return letter === "m" && count === 5 ? (day: number) => Array.from(named(day))[0]! : named;
}

// ---------------------------------------------------------------- numbers

type NumberPart =
  | { is: "plain"; text: string }
  /** A digit; "0" shows even where the number has none. */
  | { is: "digit"; always: boolean };
interface Section {
  whole: NumberPart[];
  /** Behind the point; undefined without one. */
  after: NumberPart[] | undefined;
  inThousands: boolean;
  /** By how many places the point moves: two to the right for each %, three to the left for a comma at the end. */
  moves: number;
}

/** What a language puts between thousands and before decimals. */
interface Signs {
  thousands: string;
  point: string;
}
function signsIn(language: string): Signs {
  const parts = new Intl.NumberFormat(language, { numberingSystem: "latn" }).formatToParts(
    1_234_567.8,
  );
  const signOf = (type: "group" | "decimal") => parts.find((part) => part.type === type)!.value;
  return { thousands: signOf("group"), point: signOf("decimal") };
}

/** "Above 0;below 0;0", of which the last ones can be left out. */
function numbers({ pieces, language }: Pieces): Pattern {
  const signs = signsIn(language);
  const sections: Section[] = [];
  let from = 0;
  for (let at = 0; at <= pieces.length; at += 1) {
    const piece = pieces[at];
    if (piece && !(piece.is === "sign" && piece.sign === ";")) continue;
    const section = sectionOf(pieces.slice(from, at));
    if ("trouble" in section) return section;
    sections.push(section);
    from = at + 1;
  }
  if (sections.length > 3) return { trouble: "A number's pattern has three parts at most." };
  const [above, below, none] = sections;
  return {
    write: (number) => {
      if (number === 0 && none) return inSection(none, 0, signs).text;
      if (number < 0 && below) return inSection(below, -number, signs).text;
      const { text, isNone } = inSection(above!, Math.abs(number), signs);
      // Nobody writes a minus before 0.
      return number < 0 && !isNone ? `-${text}` : text;
    },
  };
}

function sectionOf(pieces: readonly Piece[]): Section | { trouble: string } {
  const section: Section = { whole: [], after: undefined, inThousands: false, moves: 0 };
  const isDigit = (piece: Piece | undefined) =>
    piece?.is === "sign" && (piece.sign === "0" || piece.sign === "#");
  for (const [at, piece] of pieces.entries()) {
    const parts = section.after ?? section.whole;
    if (piece.is === "plain") parts.push(piece);
    else if (isDigit(piece)) parts.push({ is: "digit", always: piece.sign === "0" });
    else if (piece.sign === "." && !section.after) section.after = [];
    else if (piece.sign === "," && pieces.slice(0, at).some(isDigit)) {
      // Between digits it parts the thousands, and behind the last one it leaves three away.
      const next = pieces.slice(at + 1).find((each) => !(each.is === "sign" && each.sign === ","));
      if (isDigit(next) && !section.after) section.inThousands = true;
      else section.moves -= 3;
    } else if (!isPlain(piece.sign)) {
      return {
        trouble: `“${piece.sign}” means nothing in the pattern of a number. 0 is a digit that always shows and # one that shows if there is one, as in "0.00", "#,##0" or "0%". Other words go in quotes.`,
      };
    } else {
      if (piece.sign === "%") section.moves += 2;
      parts.push({ is: "plain", text: piece.sign });
    }
  }
  return section;
}

const countDigits = (parts: readonly NumberPart[]) => parts.filter(({ is }) => is === "digit");

function inSection(
  section: Section,
  number: number,
  { thousands, point }: Signs,
): { text: string; isNone: boolean } {
  const { whole, after, inThousands, moves } = section;
  const places = countDigits(after ?? []).length;
  const [digits, decimals] = digitsOf(number, moves, places);
  const isNone = /^0*$/.test(digits + decimals);
  // Its digits from the right, and all that are left at the first place there is.
  let left = digits;
  let taken = 0;
  let open = countDigits(whole).length;
  let text = "";
  const put = (digit: string) => {
    if (inThousands && taken > 0 && taken % 3 === 0) text = thousands + text;
    text = digit + text;
    taken += 1;
  };
  for (const part of whole.toReversed()) {
    if (part.is === "plain") {
      text = part.text + text;
      continue;
    }
    open -= 1;
    if (left !== "") {
      put(left.at(-1)!);
      left = left.slice(0, -1);
    } else if (part.always) put("0");
    if (open === 0) for (const digit of Array.from(left).toReversed()) put(digit);
  }
  if (!after) return { text, isNone };
  text += point;
  const shown = decimals.replace(/0+$/, "").length;
  let at = 0;
  const last = countDigits(after).findLastIndex((part) => part.is === "digit" && part.always);
  for (const part of after) {
    if (part.is === "plain") text += part.text;
    else {
      if (at < shown || at <= last) text += decimals[at]!;
      at += 1;
    }
  }
  return { text, isNone };
}

/**
 * The digits before and behind the point, rounded half away from zero by the 15 digits that
 * Excel shows. The point is moved in the digits, as nothing is lost there.
 */
function digitsOf(number: number, moves: number, places: number): [string, string] {
  const [written, power = "0"] = number.toExponential(14).split("e") as [string, string];
  const digits = written.replace(".", "");
  /** Where the point stands in them. */
  const point = 1 + Number(power) + moves;
  const all = "0".repeat(Math.max(0, -point)) + digits.padEnd(Math.max(0, point), "0");
  const before = Math.max(0, point);
  const kept = all.slice(0, before + places).padEnd(before + places, "0");
  const isUp = (all[before + places] ?? "0") >= "5";
  const rounded = String(BigInt(`0${kept}`) + (isUp ? 1n : 0n)).padStart(places + 1, "0");
  const end = rounded.length - places;
  return [rounded.slice(0, end).replace(/^0+/, ""), rounded.slice(end)];
}

/** A pattern that isn't known until the Formula is worked out. */
export const noPattern = (trouble: string) => new Failed("#VALUE!", trouble);
