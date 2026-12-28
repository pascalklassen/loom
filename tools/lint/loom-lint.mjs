// Loom's own lint rules, for the style guide's rules a parser can check
// (docs/STYLEGUIDE.md). .oxlintrc.json says where each applies.

import { readFileSync } from "node:fs";

/** A shortcut written out by hand: `Ctrl+Enter`, `Alt + N`, `⌘K`. */
const handWrittenChord =
  /\b(?:Ctrl|Control|Cmd|Command|Alt|Option|Opt|Shift|Meta|Mod)\s*\+\s*\S|[⌘⌥⇧⌃]/;

/**
 * Functions that take a chord and show it as the platform writes it, or name
 * it as the platform's keys for `aria-keyshortcuts`.
 */
const chordFormatters = new Set(["formatChord", "ariaShortcut"]);

/** Loom's own names on a Tailwind scale, as globals.css registers them (`--radius-lg`). */
const themeNames = (/** @type {string} */ scale) =>
  new Set(
    [
      ...globalsCss.matchAll(
        new RegExp(`--${scale}-([a-z0-9]+(?:-[a-z0-9]+)*)(?:--[a-z-]+)?:`, "g"),
      ),
    ].map(([, name]) => name),
  );
const globalsCss = readFileSync(
  new URL("../../packages/ui/src/styles/globals.css", import.meta.url),
  "utf8",
);
const corners = themeNames("radius");
const shadows = themeNames("shadow");
const textSteps = themeNames("text");

/** The names Tailwind gives a scale by itself; one Loom doesn't register is not a token. */
const tailwindStep = /^(?:\d?xs|sm|md|base|lg|\d?xl|inner)$/;
/** A value written at the call site: `[7px]`, or `(--some-variable)`. */
const ownValue = /^[[(]/;

const spacing =
  /^-?(?:(?:scroll-)?[pm](?:[xytrblse]|bs|be)?|gap(?:-[xy])?|space-[xy]|inset(?:-(?:[xyse]|bs|be))?|top|right|bottom|left|start|end|indent|border-spacing(?:-[xy])?)-\[(.+)\]$/;

/**
 * What is wrong with one class, or null. `known` says the string is surely a
 * class list, so a word that is also English (`shadow`) can be told for one.
 *
 * @param {string} className
 * @param {boolean} known
 * @returns {string | null}
 */
function offToken(className, known) {
  // Colons inside brackets belong to a selector or a value.
  const parts = className.split(/:(?![^[(]*[\])])/);
  const utility = (parts.pop() ?? "").replaceAll(/^!|!$/g, "");
  if (
    parts.some((variant) => /^(?:not-)?dark$/.test(variant) || /\.dark(?![a-z-])/.test(variant)) ||
    utility.includes("light-dark(")
  ) {
    return "A component sets no colour of its own for dark: give the token both sides in tokens.css.";
  }
  /** @param {Set<string | undefined>} names @param {string} value */
  const off = (names, value) =>
    ownValue.test(value) || (tailwindStep.test(value) && !names.has(value));

  const corner = /^rounded(?:-(?:tl|tr|bl|br|ss|se|es|ee|[trblse]))?(?:-(.+))?$/.exec(utility);
  if (corner && (corner[1] === undefined ? known : off(corners, corner[1]))) {
    return `Take a corner from the theme: rounded-${[...corners].join(", rounded-")}, or full or none.`;
  }
  const shadow = /^(inset-|drop-|text-)?shadow(?:-(.+))?$/.exec(utility);
  if (shadow && shadow[2] !== "none") {
    const [, kind, value] = shadow;
    if (value === undefined ? known || kind : kind || off(shadows, value)) {
      return `Take a shadow from the theme: shadow-${[...shadows].join(", shadow-")}.`;
    }
  }
  if (/^font-(?:serif$|[[(])/.test(utility)) {
    return "Take a font from the theme: font-sans, font-mono, or font-page for a Page.";
  }
  const text = /^text-([^/]+)/.exec(utility)?.[1];
  if (
    (text && (tailwindStep.test(text) || /^\dxl$/.test(text)) && !textSteps.has(text)) ||
    /^text-\[(?:length:|[\d.]|calc|clamp|min|max)/.test(utility) ||
    /^(?:leading|tracking)-\[/.test(utility)
  ) {
    return `Take a text size from the theme: text-${[...textSteps].join(", text-")}.`;
  }
  const space = spacing.exec(utility);
  // What a phone keeps free (its notch, say) is no spacing of Loom's.
  if (space && !space[1]?.includes("env(")) {
    return "Take spacing from the theme's scale (p-2.5, gap-1), not a length of its own.";
  }
  return null;
}

/** Style properties whose value a theme sets. */
const themedStyle =
  /^(?:border(?:\w+)?Radius|boxShadow|textShadow|font|fontFamily|fontSize|(?:padding|margin|inset)(?:[A-Z]\w*)?|(?:row|column)?[gG]ap)$/;

/**
 * Whether `node` sits in a JSX attribute called `name`, or in a call to one of
 * `callees`.
 *
 * @param {Node} node
 * @param {string} attribute
 * @param {RegExp} [callees]
 */
function within(node, attribute, callees) {
  for (let up = node.parent; up; up = up.parent) {
    if (up.type === "JSXAttribute") {
      return /** @type {Node | undefined} */ (/** @type {unknown} */ (up.name))?.name === attribute;
    }
    if (callees && up.type === "CallExpression" && callees.test(up.callee?.name ?? "")) return true;
  }
  return false;
}

/**
 * The little of an ESTree node these rules read.
 *
 * @typedef {{ type: string, value?: unknown, parent?: Node, callee?: Node, name?: string }} Node
 * @typedef {{ report: (problem: { node: Node, message: string }) => void }} Context
 */

export default {
  meta: { name: "loom" },
  rules: {
    "shortcut-labels": {
      meta: { type: "problem" },
      /** @param {Context} context */
      create(context) {
        /**
         * @param {Node} node
         * @param {unknown} text
         */
        const check = (node, text) => {
          if (typeof text !== "string" || !handWrittenChord.test(text)) return;
          const call = node.parent;
          if (
            call?.type === "CallExpression" &&
            call.callee?.type === "Identifier" &&
            chordFormatters.has(call.callee.name ?? "")
          ) {
            return;
          }
          context.report({
            node,
            message:
              "Show a shortcut with shortcutLabel(actionId), or formatChord(chord, platform) for a chord with no action, so it reads `⌘,` on macOS and `Ctrl+,` elsewhere.",
          });
        };
        return {
          /** @param {Node} node */
          Literal: (node) => check(node, node.value),
          /** @param {Node} node */
          JSXText: (node) => check(node, node.value),
          /** @param {Node & { value: { cooked: string | null } }} node */
          TemplateElement: (node) => check(node, node.value.cooked),
        };
      },
    },
    // What a theme sets reaches a component only through tokens
    // (docs/adr/0006-a-theme-is-values-not-css.md).
    "theme-tokens": {
      meta: { type: "problem" },
      /** @param {Context} context */
      create(context) {
        /**
         * @param {Node} node
         * @param {unknown} text
         */
        const check = (node, text) => {
          if (typeof text !== "string") return;
          const known = within(node, "className", /^(?:cn|cva|clsx)$/);
          for (const className of text.split(/\s+/)) {
            const problem = offToken(className, known);
            if (problem) context.report({ node, message: `\`${className}\`: ${problem}` });
          }
        };
        return {
          /** @param {Node} node */
          Literal: (node) => check(node, node.value),
          /** @param {Node & { value: { cooked: string | null } }} node */
          TemplateElement: (node) => check(node, node.value.cooked),
          /** @param {Node & { key: Node, value: Node }} node */
          Property: (node) => {
            const name = String(node.key.name ?? node.key.value);
            if (!themedStyle.test(name) || node.value.type !== "Literal") return;
            const value = node.value.value;
            if (value === 0 || value === "inherit" || String(value).includes("var(--")) return;
            if (!within(node, "style")) return;
            context.report({
              node,
              message: `\`${name}\` is a theme's to set: use a class, or a token (\`var(--…)\`).`,
            });
          },
        };
      },
    },
  },
};
