// A line's words and signs as a tree, bound together as Excel binds them.

import type { Token } from "./tokens.ts";
import { Wrong } from "./wrong.ts";

/** Excel's own two limits. */
export const maxLength = 8192;
export const maxDepth = 64;

export interface Place {
  from: number;
  to: number;
}
export type NameToken = Extract<Token, { is: "name" }>;
export type TextToken = Extract<Token, { is: "text" }>;
export type Node = Place &
  (
    | { is: "number"; number: number }
    | { is: "checkbox"; checked: boolean }
    | { is: "text"; token: TextToken }
    /** A name, and those that follow it after a dot. With `all` they follow ALL([Tasks]). */
    | { is: "name"; all?: NameToken; steps: NameToken[] }
    /** One that stands alone. What it could have meant is known where the names are. */
    | { is: "word"; word: string }
    | { is: "call"; word: Token & { is: "word" }; args: Node[] }
    /**
     * Signs that bind equally, from left to right. One node however many there
     * are, so that the longest line is no deeper than its brackets.
     */
    | { is: "chain"; first: Node; rest: { sign: string; node: Node }[] }
    /** A - in front. */
    | { is: "minus"; of: Node }
    /** So many % behind. */
    | { is: "percent"; of: Node; times: number }
  );

export const isAll = (token: Token | undefined) =>
  token?.is === "word" && token.word.toUpperCase() === "ALL";

const strength = new Map([
  ["=", 1],
  ["<>", 1],
  ["<", 1],
  [">", 1],
  ["<=", 1],
  [">=", 1],
  ["&", 2],
  ["+", 3],
  ["-", 3],
  ["*", 4],
  ["/", 4],
  ["^", 5],
]);

export function treeOf(tokens: readonly Token[]): Node {
  let at = 0;
  let depth = 0;
  const signAt = (index: number) => {
    const token = tokens[index];
    return token?.is === "sign" ? token.sign : undefined;
  };

  /** What stands in brackets, as deep as they go. */
  function inside<Read>(opening: Place, read: () => Read): Read {
    depth += 1;
    if (depth > maxDepth) {
      throw new Wrong(`Parentheses can go ${maxDepth} deep, and these go deeper.`, opening);
    }
    const found = read();
    depth -= 1;
    return found;
  }

  function call(word: Token & { is: "word" }): Node {
    const args: Node[] = [];
    at += 1;
    while (signAt(at) !== ")") {
      args.push(chain(0));
      if (signAt(at) !== ",") break;
      at += 1;
      if (signAt(at) === ")")
        throw new Wrong("Something is missing after this comma.", tokens[at - 1]!);
    }
    const close = tokens[at];
    if (signAt(at) !== ")") {
      if (close?.is === "odd") throw new Wrong(close.message, close);
      throw close
        ? new Wrong(`“${wordsOf(close)}” doesn't fit here.${hintFor(close, tokens[at - 1])}`, close)
        : new Wrong(`${word.word.toUpperCase()} has no ) at its end.`, word);
    }
    at += 1;
    return { is: "call", word, args, from: word.from, to: close!.to };
  }

  /** The names behind one, each after a dot. */
  function steps(): NameToken[] {
    const found: NameToken[] = [];
    while (signAt(at) === ".") {
      const step = tokens[at + 1];
      if (step?.is === "odd") throw new Wrong(step.message, step);
      if (step?.is !== "name") {
        throw new Wrong("After a dot comes a Property's name in [ ].", step ?? tokens[at]!);
      }
      found.push(step);
      at += 2;
    }
    return found;
  }

  /** ALL([Tasks]), which takes the name of a Database and nothing else. */
  function all(word: Token): Node {
    const [name, close] = [tokens[at + 1], tokens[at + 2]];
    if (name?.is === "odd") throw new Wrong(name.message, name);
    if (name?.is !== "name" || (close && signAt(at + 2) !== ")")) {
      const wrong = name?.is === "name" ? close! : name;
      throw new Wrong(
        "ALL needs the name of a Database in [ ], and nothing else: ALL([Tasks]).",
        wrong ?? word,
      );
    }
    if (!close) throw new Wrong("ALL has no ) at its end.", word);
    at += 3;
    const behind = steps();
    return {
      is: "name",
      all: name,
      steps: behind,
      from: word.from,
      to: (behind.at(-1) ?? close).to,
    };
  }

  /** One value, with what stands right before and behind it. */
  function one(): Node {
    const minuses: Token[] = [];
    while (signAt(at) === "-" || signAt(at) === "+") {
      if (signAt(at) === "-") minuses.push(tokens[at]!);
      at += 1;
    }
    let node = bare();
    let times = 0;
    for (; signAt(at + times) === "%"; times += 1);
    if (times > 0) {
      at += times;
      node = { is: "percent", of: node, times, from: node.from, to: tokens[at - 1]!.to };
    }
    // Two take each other back, so more than two are never needed.
    const needed = minuses.length > 2 ? 2 - (minuses.length % 2) : minuses.length;
    for (const minus of minuses.slice(0, needed).toReversed()) {
      node = { is: "minus", of: node, from: minus.from, to: node.to };
    }
    return node;
  }

  function bare(): Node {
    const token = tokens[at];
    if (!token) throw new Wrong("Something is missing at the end.", tokens.at(-1)!);
    at += 1;
    const { from, to } = token;
    switch (token.is) {
      case "odd":
        throw new Wrong(token.message, token);
      case "number":
        return { is: "number", number: token.number, from, to };
      case "text":
        return { is: "text", token, from, to };
      case "name": {
        const named = [token, ...steps()];
        return { is: "name", steps: named, from, to: named.at(-1)!.to };
      }
      case "word": {
        if (signAt(at) === "(") {
          return isAll(token) ? all(token) : inside(token, () => call(token));
        }
        if (/^(true|false)$/i.test(token.word)) {
          return { is: "checkbox", checked: token.word.length === 4, from, to };
        }
        return { is: "word", word: token.word, from, to };
      }
      case "sign": {
        if (token.sign === "(") {
          const found = inside(token, () => chain(0));
          const close = tokens[at];
          if (close?.is === "odd") throw new Wrong(close.message, close);
          if (signAt(at) !== ")") {
            throw close
              ? new Wrong(
                  `“${wordsOf(close)}” doesn't fit here.${hintFor(close, tokens[at - 1])}`,
                  close,
                )
              : new Wrong("This ( has no ).", token);
          }
          at += 1;
          return found;
        }
        throw new Wrong(`Something is missing before “${token.sign}”.`, token);
      }
    }
  }

  function chain(least: number): Node {
    const first = one();
    let node = first;
    for (;;) {
      const sign = signAt(at) ?? "";
      const power = strength.get(sign) ?? 0;
      if (power <= least) return node;
      at += 1;
      const right = chain(power);
      if (node.is === "chain" && node !== first && strength.get(node.rest[0]!.sign) === power) {
        node.rest.push({ sign, node: right });
        node.to = right.to;
      } else {
        node = {
          is: "chain",
          first: node,
          rest: [{ sign, node: right }],
          from: node.from,
          to: right.to,
        };
      }
    }
  }

  if (tokens.length === 0) throw new Wrong("Nothing is written yet.", { from: 0, to: 0 });
  const node = chain(0);
  const left = tokens[at];
  if (left?.is === "odd") throw new Wrong(left.message, left);
  if (left)
    throw new Wrong(`“${wordsOf(left)}” doesn't fit here.${hintFor(left, tokens[at - 1])}`, left);
  return node;
}

function wordsOf(token: Token): string {
  switch (token.is) {
    case "number":
      return String(token.number);
    case "name":
      return `[${token.name}]`;
    case "word":
      return token.word;
    case "sign":
      return token.sign;
    default:
      return "Text";
  }
}

function hintFor(token: Token, before: Token | undefined): string {
  if (token.is !== "sign") {
    return token.is === "word" && /^(and|or)$/i.test(token.word)
      ? ` Conditions go inside: ${token.word.toUpperCase()}( , ).`
      : " A sign such as + or & is missing before it.";
  }
  if (token.sign === "," && before?.is === "number")
    return " A number is written with a point: 2.5.";
  if (token.sign === ".") return " A dot goes right after a name in [ ].";
  if (token.sign === ")") return " It has no ( before it.";
  return "";
}
