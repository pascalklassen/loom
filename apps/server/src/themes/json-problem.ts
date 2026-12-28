// Where a text stops being JSON, and what is wrong there, in words for whoever
// writes the file by hand. JSON.parse says neither for every mistake.

export interface JsonProblem {
  /** From 1. */
  line: number;
  message: string;
}

/** JSON's own white space, then one of its tokens. */
const space = /[ \t\n\r]*/y;
const token =
  // oxlint-disable-next-line no-control-regex -- JSON takes none of them in a text
  /[{}[\],:]|"[^"\\\u0000-\u001f]*(?:\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4})[^"\\\u0000-\u001f]*)*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?(?![\w.])|(?:true|false|null)(?!\w)/y;

type Expected = "value" | "name" | "colon" | "comma" | "nothing";

/** The first problem of a text that JSON.parse refused. */
export function jsonProblem(text: string): JsonProblem {
  const open: ("{" | "[")[] = [];
  let expected: Expected = "value";
  // Right after `{` or `[`, which may close at once.
  let first = false;
  let at = 0;
  const problem = (message: string): JsonProblem => ({
    line: text.slice(0, at).split("\n").length,
    message,
  });
  for (;;) {
    space.lastIndex = at;
    space.test(text);
    at = space.lastIndex;
    const inside = open.at(-1);
    if (at === text.length) {
      const closing = inside === "[" ? "]" : "}";
      return problem(
        inside ? `The file ends too early. A \`${closing}\` is missing.` : "The file is empty.",
      );
    }
    token.lastIndex = at;
    const found = token.exec(text)?.[0];
    if (found === undefined) return problem(notAToken(text.slice(at)));
    if (expected === "nothing") return problem("Nothing can follow the last `}`.");

    if (found === "}" || found === "]") {
      if (inside !== (found === "}" ? "{" : "["))
        return problem(`\`${found}\` closes nothing here.`);
      if (expected === "colon" || (expected === "value" && inside === "{")) {
        return problem(`A value is missing before \`${found}\`.`);
      }
      if (expected !== "comma" && !first)
        return problem(`A comma is too many before \`${found}\`.`);
      open.pop();
      expected = open.length > 0 ? "comma" : "nothing";
    } else if (expected === "comma") {
      if (found !== ",") return problem(`A comma is missing before \`${shown(found)}\`.`);
      expected = inside === "{" ? "name" : "value";
    } else if (expected === "colon") {
      if (found !== ":") return problem(`A colon is missing before \`${shown(found)}\`.`);
      expected = "value";
    } else if (expected === "name") {
      if (!found.startsWith('"'))
        return problem(`A name in quotes belongs before \`${shown(found)}\`.`);
      expected = "colon";
    } else if (found === "{" || found === "[") {
      open.push(found);
      first = true;
      expected = found === "{" ? "name" : "value";
      at = token.lastIndex;
      continue;
    } else if (found === "," || found === ":") {
      return problem(`A value is missing before \`${found}\`.`);
    } else {
      expected = open.length > 0 ? "comma" : "nothing";
    }
    first = false;
    at = token.lastIndex;
  }
}

/** What stands where no token of JSON's can begin. */
function notAToken(rest: string): string {
  if (/^\/[/*]/.test(rest)) return "A theme's file takes no comments.";
  if (rest.startsWith('"')) return "This text lacks its closing quote, or holds a `\\` it can't.";
  const word = /^[^\s,:{}[\]"]+/.exec(rest)?.[0] ?? rest.slice(0, 1);
  return `\`${shown(word)}\` isn't JSON. Names, words and colours go in double quotes.`;
}

/** Short enough for a message, and without the backticks that set it in mono. */
function shown(found: string): string {
  const plain = found.replaceAll("`", "'");
  return plain.length > 30 ? `${plain.slice(0, 29)}…` : plain;
}
