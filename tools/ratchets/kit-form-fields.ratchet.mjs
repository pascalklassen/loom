// A form field in the web app is the kit's (packages/ui/src/components:
// Input, InputGroup, Textarea, Switch, Checkbox, RadioGroup), so it takes
// Loom's look, focus ring and a thumb's size on a touch screen
// (docs/STYLEGUIDE.md). A field the kit lacks is added to the kit for it. This
// flags a raw <input>,
// <select> or <textarea> in apps/web's shipped source, counted per file and
// kind. A hidden file picker (<input type="file" hidden>) draws nothing, so it
// is left alone.

import { join } from "node:path";
import { readFileSync } from "node:fs";
import { parseSync, Visitor } from "oxc-parser";
import { repoPath, shippedSourceFiles } from "./module-specifiers.mjs";

const fields = new Set(["input", "select", "textarea"]);
const stories = /\.stories\.[^.]+$/;

/** @param {{ repoRoot: string }} context */
export default function kitFormFields({ repoRoot }) {
  return shippedSourceFiles(join(repoRoot, "apps", "web", "src"))
    .filter((file) => file.endsWith(".tsx") && !stories.test(file))
    .flatMap((file) => {
      /** @type {Map<string, number>} */
      const counts = new Map();
      for (const field of rawFieldsIn(file)) counts.set(field, (counts.get(field) ?? 0) + 1);
      const shown = repoPath(repoRoot, file);
      return [...counts].map(([field, count]) => `${shown} has ${count} raw ${field}`);
    });
}

/**
 * Each raw field in a file, as `<input type="checkbox">`, `<select>` and so on.
 *
 * @param {string} file
 * @returns {string[]}
 */
function rawFieldsIn(file) {
  const result = parseSync(file, readFileSync(file, "utf8"));
  /** @type {string[]} */
  const found = [];
  new Visitor({
    JSXOpeningElement: (node) => {
      if (node.name.type !== "JSXIdentifier" || !fields.has(node.name.name)) return;
      const type = attributeText(node.attributes, "type");
      const hidden = node.attributes.some(
        (attribute) =>
          attribute.type === "JSXAttribute" &&
          attribute.name.type === "JSXIdentifier" &&
          attribute.name.name === "hidden",
      );
      if (type === "file" && hidden) return;
      found.push(type === null ? `<${node.name.name}>` : `<${node.name.name} type="${type}">`);
    },
  }).visit(result.program);
  return found;
}

/**
 * A JSX attribute's string value, or null when it is absent or computed.
 *
 * @param {import("oxc-parser").JSXAttributeItem[]} attributes
 * @param {string} name
 * @returns {string | null}
 */
function attributeText(attributes, name) {
  for (const attribute of attributes) {
    if (
      attribute.type === "JSXAttribute" &&
      attribute.name.type === "JSXIdentifier" &&
      attribute.name.name === name &&
      attribute.value?.type === "Literal" &&
      typeof attribute.value.value === "string"
    ) {
      return attribute.value.value;
    }
  }
  return null;
}
