// While the pointer selects, the text stays under it: the editor keeps the caret well
// away from the edges, and would scroll a line near one away as it is pressed, which
// selects other words than the person sees.

import { Extension } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { seenOf } from "./seen-of.ts";

export const StillUnderPointer = Extension.create({
  name: "stillUnderPointer",
  addProseMirrorPlugins: () => [
    new Plugin<boolean>({
      // Whether the pointer put the selection where it is now.
      state: {
        init: () => false,
        apply: (tr) => tr.getMeta("pointer") === true,
      },
      props: {
        handleScrollToSelection(view) {
          if (!this.getState(view.state)) return false;
          const { top, bottom } = view.coordsAtPos(view.state.selection.head);
          const page = seenOf(view.dom);
          return top >= page.top && bottom <= page.bottom;
        },
      },
    }),
  ],
});
