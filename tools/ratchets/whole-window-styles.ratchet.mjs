// A `:has()` that names nothing has the browser style the whole window anew with every
// element that comes or goes, 15 to 25 ms each time on a Page with tables. That is so where
// anything at all can have it (`:has(> .page-end) .page-text`), and where it is about any
// element in what has it (`tr:has(> th) > *`). Name both by a tag, a class or an attribute:
// `article:has(> .page-end) .page-text`, `th ~ td`. The one that is left is for paper alone.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { repoPath, shippedSourceFiles } from "./module-specifiers.mjs";

const stylesDir = "packages/ui/src/styles";
/** As Tailwind writes the second: `group-has-disabled/card:[&>:first-child]:opacity-50`. */
const ofAnyInIt =
  /(?<![\w-])(?:group-|peer-)?has-[^\s"'`]*?:(?:\[&(?:>|_)(?:\*|:)[^\s"'`]*\]|\*{1,2}):/g;

/** @param {{ repoRoot: string }} context */
export default function wholeWindowStyles({ repoRoot }) {
  const styles = readdirSync(join(repoRoot, stylesDir))
    .filter((file) => file.endsWith(".css"))
    .flatMap((file) =>
      selectorsIn(readFileSync(join(repoRoot, stylesDir, file), "utf8"))
        .filter(isAboutAny)
        .map((selector) => `${stylesDir}/${file} has ${selector}`),
    );
  const classes = ["apps/web/src", "packages/ui/src"]
    .flatMap((folder) => shippedSourceFiles(join(repoRoot, folder)))
    .flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(ofAnyInIt)].map(
        ([found]) => `${repoPath(repoRoot, file)} has ${found}`,
      ),
    );
  return [...styles, ...classes];
}

/**
 * Every selector with a `:has()`, each of a list by itself.
 * @param {string} css
 */
function selectorsIn(css) {
  return [...css.replaceAll(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{};]*:has\([^{};]*)\{/g)]
    .flatMap(([, list = ""]) => splitAt(list, /,/))
    .map((selector) => selector.trim().replaceAll(/\s+/g, " "))
    .filter((selector) => selector.includes(":has("));
}

/**
 * Whether the element that has it, or the one that is styled, can be any.
 * @param {string} selector
 */
function isAboutAny(selector) {
  const parts = splitAt(selector, /[\s>+~]/).filter((part) => part !== "");
  const has = parts.findIndex((part) => splitAt(part, /:(?=has\()/).length > 1);
  return has !== -1 && (isAny(parts[has]) || isAny(parts.at(-1)));
}

/**
 * Whether a part of a selector names no tag, class, id or attribute outside `:not()` and `:has()`.
 * @param {string | undefined} part
 */
function isAny(part = "") {
  const named = part.replaceAll(/:(?:not|has|nth-[\w-]+)\((?:[^()]|\([^()]*\))*\)/g, "");
  return !/(?:^|\()[a-z]|[.#[&]|:root/i.test(named);
}

/**
 * Splits where nothing is open around it, so not within brackets.
 * @param {string} text
 * @param {RegExp} at
 */
function splitAt(text, at) {
  /** @type {string[]} */
  const parts = [""];
  let depth = 0;
  for (const [index, letter] of [...text].entries()) {
    if ("([".includes(letter)) depth += 1;
    if (")]".includes(letter)) depth -= 1;
    const isHere = depth === 0 && text.slice(index).search(at) === 0;
    if (isHere) parts.push("");
    else parts[parts.length - 1] += letter;
  }
  return parts;
}
