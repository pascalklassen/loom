// Shift+Enter goes on in another line of the same block. A cell has lines of its own, so
// there it does what Enter does, and in code a line is a line.

import { Extension } from "@tiptap/core";
import { splitBlock } from "@tiptap/pm/commands";
import { TextSelection } from "@tiptap/pm/state";
import { isInTable } from "@tiptap/pm/tables";

export const LineBreaks = Extension.create({
  name: "lineBreaks",
  addKeyboardShortcuts: () => ({
    "Shift-Enter": ({ editor: { state, view } }) => {
      const { tr, selection, schema } = state;
      if (!(selection instanceof TextSelection)) return false;
      if (isInTable(state)) return splitBlock(state, view.dispatch);
      const { $from } = selection;
      if ($from.parent.type.spec.code) tr.insertText("\n");
      else {
        const marks = state.storedMarks ?? $from.marks();
        tr.deleteSelection();
        tr.insert(tr.selection.from, schema.nodes["hardBreak"]!.create());
        // What was bold goes on so.
        tr.ensureMarks(marks);
      }
      view.dispatch(tr.scrollIntoView());
      return true;
    },
  }),
});
