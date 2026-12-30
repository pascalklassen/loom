// Where a text stops being JSON, and what is wrong there, in words for whoever
// writes the file by hand. JSON.parse says neither for every mistake.

import { t } from "@loom/language";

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
        inside
          ? t("server.themes.json.endsEarly", { sign: closing })
          : t("server.themes.json.empty"),
      );
    }
    token.lastIndex = at;
    const found = token.exec(text)?.[0];
    if (found === undefined) return problem(notAToken(text.slice(at)));
    if (expected === "nothing") return problem(t("server.themes.json.afterEnd"));

    if (found === "}" || found === "]") {
      if (inside !== (found === "}" ? "{" : "["))
        return problem(t("server.themes.json.closesNothing", { sign: found }));
      if (expected === "colon" || (expected === "value" && inside === "{")) {
        return problem(t("server.themes.json.noValue", { sign: found }));
      }
      if (expected !== "comma" && !first)
        return problem(t("server.themes.json.extraComma", { sign: found }));
      open.pop();
      expected = open.length > 0 ? "comma" : "nothing";
    } else if (expected === "comma") {
      if (found !== ",") return problem(t("server.themes.json.noComma", { sign: shown(found) }));
      expected = inside === "{" ? "name" : "value";
    } else if (expected === "colon") {
      if (found !== ":") return problem(t("server.themes.json.noColon", { sign: shown(found) }));
      expected = "value";
    } else if (expected === "name") {
      if (!found.startsWith('"'))
        return problem(t("server.themes.json.noName", { sign: shown(found) }));
      expected = "colon";
    } else if (found === "{" || found === "[") {
      open.push(found);
      first = true;
      expected = found === "{" ? "name" : "value";
      at = token.lastIndex;
      continue;
    } else if (found === "," || found === ":") {
      return problem(t("server.themes.json.noValue", { sign: found }));
    } else {
      expected = open.length > 0 ? "comma" : "nothing";
    }
    first = false;
    at = token.lastIndex;
  }
}

/** What stands where no token of JSON's can begin. */
function notAToken(rest: string): string {
  if (/^\/[/*]/.test(rest)) return t("server.themes.json.comments");
  if (rest.startsWith('"')) return t("server.themes.json.noQuote");
  const word = /^[^\s,:{}[\]"]+/.exec(rest)?.[0] ?? rest.slice(0, 1);
  return t("server.themes.json.notJson", { word: shown(word) });
}

/** Short enough for a message, and without the backticks that set it in mono. */
function shown(found: string): string {
  const plain = found.replaceAll("`", "'");
  return plain.length > 30 ? `${plain.slice(0, 29)}…` : plain;
}
