// Loom's own lint rules, for the style guide's rules a parser can check
// (docs/STYLEGUIDE.md). .oxlintrc.json says where each applies.

/** A shortcut written out by hand: `Ctrl+Enter`, `Alt + N`, `⌘K`. */
const handWrittenChord =
  /\b(?:Ctrl|Control|Cmd|Command|Alt|Option|Opt|Shift|Meta|Mod)\s*\+\s*\S|[⌘⌥⇧⌃]/;

/**
 * Functions that take a chord and show it as the platform writes it, or name
 * it as the platform's keys for `aria-keyshortcuts`.
 */
const chordFormatters = new Set(["formatChord", "ariaShortcut"]);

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
  },
};
