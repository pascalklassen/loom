// What Loom says is in US English (docs/STYLEGUIDE.md, Copy). This flags a
// British spelling in the words of every app's and package's shipped source:
// strings, templates and JSX text. Names in the code and in what is stored keep
// their spelling, so a string without a space that starts in lower case (a key, a
// module's path) is left alone, and so are comments, stories and tests.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseSync, Visitor } from "oxc-parser";
import { repoPath, shippedSourceFiles } from "./module-specifiers.mjs";

const british = new RegExp(
  String.raw`\b(?:${[
    "colour(?:s|ed|ing|ful)?",
    "favourites?",
    "behaviours?",
    "neighbour(?:s|ing)?",
    "centre[sd]?",
    "grey(?:s|ed)?",
    "licences?",
    "catalogues?",
    "any more(?=[.,:;!?”)]|$| how)",
    "whilst",
    "way round",
    "(?:un)?ticked",
    "(?:cancel|label|travel|model)l(?:ed|ing)",
    "(?:organ|recogn|real|summar|custom|synchron|minim|maxim|optim|initial|normal)is(?:e[sd]?|ing|ation)",
    "(?:learn|spel)t",
  ].join("|")})\b`,
  "gi",
);

// Google's words only find an icon, and who writes "colour" finds one too.
const notShown =
  /\/icons\/material-words\.|\.stories\.[^.]+$|(?:^|-)samples\.[^.]+$|\/(?:testing|prototype|fake|migrations)\//;

/** @param {{ repoRoot: string }} context */
export default function usSpelling({ repoRoot }) {
  return ["apps", "packages"]
    .flatMap((root) => shippedSourceFiles(join(repoRoot, root)))
    .filter((file) => /\/src\//.test(repoPath(repoRoot, file)))
    .filter((file) => !notShown.test(repoPath(repoRoot, file)))
    .flatMap((file) => britishIn(file).map((word) => `${repoPath(repoRoot, file)} says “${word}”`));
}

/**
 * The British words among those a file says.
 *
 * @param {string} file
 * @returns {string[]}
 */
function britishIn(file) {
  const source = readFileSync(file, "utf8");
  if (source.search(british) < 0) return [];
  /** @type {string[]} */
  const found = [];
  /** @param {string} text */
  const read = (text) => {
    const isKeyOrPath = !/\s/.test(text.trim()) && !/^[A-Z]/.test(text.trim());
    if (isKeyOrPath) return;
    found.push(...Array.from(text.matchAll(british), ([word]) => word.toLowerCase()));
  };
  new Visitor({
    Literal: (node) => {
      if (typeof node.value === "string") read(node.value);
    },
    TemplateElement: (node) => read(node.value.cooked ?? node.value.raw),
    JSXText: (node) => read(node.value),
  }).visit(parseSync(file, source).program);
  return found;
}
