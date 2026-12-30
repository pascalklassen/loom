// What a finished feature says stands in packages/language, in English and German
// (docs/adr/0013-texts-by-name-in-two-files.md). This flags a text that stands in the code
// of one instead: in JSX, in an attribute that is read out or shown, or given to a toast.
// A feature joins `finished` in the change that moves the last of its texts.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseSync, Visitor } from "oxc-parser";
import { repoPath, shippedSourceFiles } from "./module-specifiers.mjs";

const finished = [
  "apps/web/src/attachments",
  "apps/web/src/backups",
  "apps/web/src/code",
  "apps/web/src/crash",
  "apps/web/src/daily-notes",
  "apps/web/src/databases",
  "apps/web/src/doctor",
  "apps/web/src/export",
  "apps/web/src/files",
  "apps/web/src/find",
  "apps/web/src/git",
  "apps/web/src/home",
  "apps/web/src/import",
  "apps/web/src/keyboard",
  "apps/web/src/needs-you",
  "apps/web/src/pages",
  "apps/web/src/palette",
  "apps/web/src/projects",
  "apps/web/src/quick-note",
  "apps/web/src/reminders",
  "apps/web/src/repeats",
  "apps/web/src/settings",
  "apps/web/src/shell",
  "apps/web/src/tasks",
  "apps/web/src/trash",
  "apps/web/src/workbench",
  "apps/web/src/workspaces",
];

const shownAttributes = new Set([
  "alt",
  "aria-label",
  "description",
  "label",
  "placeholder",
  "title",
]);
const shownProperties = new Set(["description", "label", "title"]);
const saying = new Set(["couldnt", "sayFailed", "toast"]);
const stories = /(\.stories|-samples)\.[^.]+$/;
const letters = /\p{L}{2}/u;
/** The same in any language. */
const names = new Set(["Loom", "origin", "gh auth login"]);

/** @param {{ repoRoot: string }} context */
export default function textsByName({ repoRoot }) {
  return finished
    .flatMap((folder) => shippedSourceFiles(join(repoRoot, folder)))
    .filter((file) => !stories.test(file))
    .flatMap((file) =>
      textsIn(file).map((text) => `${repoPath(repoRoot, file)} says “${text}” by itself`),
    );
}

/**
 * The texts that stand in a file and are shown.
 *
 * @param {string} file
 * @returns {string[]}
 */
function textsIn(file) {
  /** @type {string[]} */
  const found = [];
  /** @param {string} text */
  const add = (text) => {
    if (letters.test(text) && !names.has(text.trim()))
      found.push(text.trim().replaceAll(/\s+/g, " "));
  };
  /**
   * What an expression can come to, where that is a text written out.
   *
   * @param {any} node
   */
  const read = (node) => {
    if (!node) return;
    if (node.type === "Literal" && typeof node.value === "string") add(node.value);
    else if (node.type === "TemplateLiteral") {
      add(node.quasis.map((/** @type {any} */ part) => part.value.cooked).join("…"));
    } else if (node.type === "ConditionalExpression") {
      read(node.consequent);
      read(node.alternate);
    } else if (node.type === "LogicalExpression") {
      read(node.left);
      read(node.right);
    } else if (node.type === "JSXExpressionContainer") read(node.expression);
  };
  new Visitor({
    JSXText: (node) => add(node.value),
    JSXElement: (node) => {
      for (const child of node.children) if (child.type === "JSXExpressionContainer") read(child);
    },
    JSXAttribute: (node) => {
      if (node.name.type === "JSXIdentifier" && shownAttributes.has(node.name.name)) {
        read(node.value);
      }
    },
    Property: (node) => {
      if (node.key.type === "Identifier" && shownProperties.has(node.key.name)) read(node.value);
    },
    CallExpression: (node) => {
      if (node.callee.type === "Identifier" && saying.has(node.callee.name)) {
        read(node.arguments[0]);
      }
    },
  }).visit(parseSync(file, readFileSync(file, "utf8")).program);
  return found;
}
