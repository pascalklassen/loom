// The words and signs of a line, and how names and texts are written in one.
// Every step here goes through the letters once, so no line can make it slow.

import { t } from "@loom/language";

/** What a name in a line means, by id. */
export type Meaning =
  | { is: "title" }
  | { is: "property"; property: string }
  /** The Pages that link here by this Property of theirs. */
  | { is: "linked"; property: string }
  /** In ALL: every row of this one. */
  | { is: "database"; database: string };

/** A text that means a Choice's, a Status's or Tags' value. */
export interface ValueMeaning {
  property: string;
  value: string;
  /**
   * Set where COUNTIF or SUMIF looks for it, since a sign can stand before it
   * there: "<>", or "=", which is only written when the name needs it.
   */
  before: string;
}

export type Token = { from: number; to: number } & (
  | { is: "number"; number: number }
  | { is: "text"; text: string; value?: ValueMeaning | undefined }
  | { is: "name"; name: string; meaning?: Meaning | undefined }
  | { is: "word"; word: string }
  | { is: "sign"; sign: string }
  /** What can't be read; `open` is what was written of a name or a text without an end. */
  | { is: "odd"; message: string; open?: { is: "name" | "text"; written: string } }
);

const code = (letter: string) => letter.codePointAt(0)!;
const [zero, nine, point] = [code("0"), code("9"), code(".")];
const isDigit = (at: number) => at >= zero && at <= nine;
const isSpace = (letter: string) => letter.trim() === "";
const isLetter = (letter: string) => /^[\p{L}\p{M}_]$/u.test(letter);

const pairs = new Set(["<>", "<=", ">="]);
const signs = new Set("+-*/^&=<>(),.%");
/** What other languages write, and what a line has instead. */
const elsewhere = new Map<string, () => string>([
  ["!=", () => t("formula.wrong.isNot")],
  ["==", () => t("formula.wrong.oneEquals")],
  ["&&", () => t("formula.wrong.twoIn", { word: "AND" })],
  ["||", () => t("formula.wrong.twoIn", { word: "OR" })],
  [";", () => t("formula.wrong.comma")],
  ["“", () => t("formula.wrong.straightQuotes")],
  ["”", () => t("formula.wrong.straightQuotes")],
  ["„", () => t("formula.wrong.straightQuotes")],
  ["'", () => t("formula.wrong.doubleQuotes")],
]);

/** A line as the person or Claude writes it, or with `stored` as Loom keeps it. */
export function tokensOf(line: string, stored = false): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  // Excel's "=" in front is no part of it.
  while (at < line.length && isSpace(line[at]!)) at += 1;
  if (line[at] === "=" && line[at + 1] !== "=") at += 1;

  while (at < line.length) {
    const from = at;
    const letter = line[at]!;
    if (isSpace(letter)) {
      at += 1;
      continue;
    }
    if (letter === "[" || letter === '"' || (stored && letter === "{")) {
      const read =
        letter === "[" ? nameAt(line, at) : letter === '"' ? textAt(line, at) : keptAt(line, at);
      at = read.to;
      tokens.push(read);
      continue;
    }
    const afterName = tokens.at(-1)?.is === "name";
    const next = line.charCodeAt(at + 1);
    if (isDigit(line.charCodeAt(at)) || (letter === "." && isDigit(next) && !afterName)) {
      at = numberEnd(line, at);
      const number = Number(line.slice(from, at));
      tokens.push(
        Number.isFinite(number)
          ? { is: "number", number, from, to: at }
          : { is: "odd", message: t("formula.wrong.largeNumber"), from, to: at },
      );
      continue;
    }
    if (isLetter(letterAt(line, at))) {
      at = wordEnd(line, at);
      tokens.push({ is: "word", word: line.slice(from, at), from, to: at });
      continue;
    }
    const two = line.slice(at, at + 2);
    const sign = pairs.has(two) ? two : letter;
    const hint = elsewhere.get(two) ?? elsewhere.get(letter);
    if (hint !== undefined) {
      at += elsewhere.has(two) ? 2 : 1;
      tokens.push({ is: "odd", message: hint(), from, to: at });
    } else if (signs.has(letter)) {
      at += sign.length;
      tokens.push({ is: "sign", sign, from, to: at });
    } else {
      const whole = letterAt(line, at);
      at += whole.length;
      tokens.push({
        is: "odd",
        message: t("formula.wrong.meansNothing", { sign: whole }),
        from,
        to: at,
      });
    }
  }
  return tokens;
}

/** The letter there, with both halves of one such as an emoji. */
const letterAt = (line: string, at: number) => String.fromCodePoint(line.codePointAt(at)!);

function numberEnd(line: string, start: number): number {
  let at = start;
  const digits = () => {
    while (isDigit(line.charCodeAt(at))) at += 1;
  };
  digits();
  if (line.charCodeAt(at) === point) at += 1;
  digits();
  // 1.5E+3, but not 2 in front of a word that starts with an E.
  const power = /^[eE][+-]?[0-9]/.exec(line.slice(at, at + 3));
  if (power) {
    at += power[0].length;
    digits();
  }
  return at;
}

export function wordEnd(line: string, start: number): number {
  let at = start;
  while (at < line.length) {
    const letter = letterAt(line, at);
    if (!isLetter(letter) && !isDigit(line.charCodeAt(at)) && letter !== ".") break;
    at += letter.length;
  }
  return at;
}

// Excel puts a ' before what would end a name early, and Loom takes it before the same.
const guarded = new Set(["[", "]", "'", "#", "@"]);

export function nameAt(line: string, from: number): Token {
  let name = "";
  let at = from + 1;
  for (; at < line.length; at += 1) {
    const letter = line[at]!;
    if (letter === "]") return { is: "name", name, from, to: at + 1 };
    if (letter === "[") break;
    if (letter === "'" && guarded.has(line[at + 1] ?? "")) {
      at += 1;
      name += line[at]!;
    } else name += letter;
  }
  return {
    is: "odd",
    message: t("formula.wrong.openName"),
    open: { is: "name", written: name },
    from,
    to: at,
  };
}

function textAt(line: string, from: number): Token {
  let text = "";
  for (let at = from + 1; at < line.length; at += 1) {
    if (line[at] !== '"') text += line[at]!;
    else if (line[at + 1] === '"') {
      at += 1;
      text += '"';
    } else return { is: "text", text, from, to: at + 1 };
  }
  return {
    is: "odd",
    message: t("formula.wrong.openText"),
    open: { is: "text", written: text },
    from,
    to: line.length,
  };
}

/** A name as a line has it. */
export function inBrackets(name: string): string {
  let written = "";
  for (let at = 0; at < name.length; at += 1) {
    const letter = name[at]!;
    const next = name[at + 1] ?? "]";
    if (letter === "[" || letter === "]" || (letter === "'" && guarded.has(next))) written += "'";
    written += letter;
  }
  return `[${written}]`;
}

/** A text as a line has it. */
export const inQuotes = (text: string) => `"${text.replaceAll('"', '""')}"`;

// The stored form: the same line, with {property:id}, {linked:id}, {database:id},
// {title} and {value:property:id} for names. A ' stands before a sign that is part of an id.

const guard = (part: string) => part.replaceAll(/[{}:']/g, (sign) => `'${sign}`);

export function meaningKept(meaning: Meaning): string {
  if (meaning.is === "title") return "{title}";
  const id = meaning.is === "database" ? meaning.database : meaning.property;
  return `{${meaning.is}:${guard(id)}}`;
}

export function valueKept({ property, value, before }: ValueMeaning): string {
  const parts = ["value", property, value, ...(before ? [before] : [])];
  return `{${parts.map(guard).join(":")}}`;
}

function keptAt(line: string, from: number): Token {
  const parts = [""];
  let at = from + 1;
  for (; at < line.length && line[at] !== "}"; at += 1) {
    if (line[at] === ":") parts.push("");
    else {
      if (line[at] === "'") at += 1;
      parts[parts.length - 1] += line[at] ?? "";
    }
  }
  const place = { from, to: Math.min(at + 1, line.length) };
  const [is, property = "", value = "", before = ""] = parts;
  if (is === "title") return { is: "name", name: "", meaning: { is }, ...place };
  if (is === "database") {
    return { is: "name", name: "", meaning: { is, database: property }, ...place };
  }
  if (is === "property" || is === "linked") {
    return { is: "name", name: "", meaning: { is, property }, ...place };
  }
  if (is === "value") {
    return { is: "text", text: "", value: { property, value, before }, ...place };
  }
  return { is: "odd", message: t("formula.wrong.unreadable"), ...place };
}
