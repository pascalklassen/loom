// "$$" and a space or Enter in a line of its own start an equation there, as "```" starts code.
// One in a line is made of "$x^2$" as it is typed (packages/pages, equations.ts).

import { equationBlockNode } from "@loom/pages";
import { Extension, InputRule } from "@tiptap/core";
import { put } from "./blocks.ts";
import { openingItself } from "./opening-itself.ts";

export const EquationTyping = Extension.create({
  name: "equation-typing",
  addInputRules: () => [
    new InputRule({
      find: /^\$\$\s$/,
      handler: ({ state: { tr, schema }, range: { from, to } }) => {
        const line = tr.doc.resolve(from);
        const node = equationBlockNode(schema, "");
        const at = line.index(-1);
        const isLine = line.parent.type.name === "paragraph" && line.parentOffset === 0;
        if (!isLine || !line.node(-1).canReplaceWith(at, at + 1, node.type)) return null;
        tr.delete(from, to);
        put(tr, { from: line.before(), to: tr.mapping.map(line.after()) }, openingItself(node));
        return undefined;
      },
    }),
  ],
});
