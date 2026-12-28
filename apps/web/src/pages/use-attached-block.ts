// What a picture's and a file's view need from the editor around them.

import { useEditorState, type ReactNodeViewProps } from "@tiptap/react";
import { grippedIn, type Gripped } from "./block-editing.ts";

type Placed = Pick<ReactNodeViewProps, "editor" | "getPos">;

/** Changes one thing about the block, which stays the same block: what holds it goes on holding it. */
export function changeBlock({ editor, getPos }: Placed, name: string, value: unknown): void {
  const at = getPos();
  if (at === undefined || editor.view.isDestroyed) return;
  editor.view.dispatch(editor.view.state.tr.setNodeAttribute(at, name, value));
}

export function useAttachedBlock({ editor, getPos }: Placed): {
  editable: boolean;
  /** How the block is held: its menu is open, or its caption is being written. */
  held: Gripped["by"] | null;
} {
  return useEditorState({
    editor,
    selector: ({ editor: { isEditable, state } }) => {
      const gripped = grippedIn(state) ?? null;
      return {
        editable: isEditable,
        held: gripped && gripped.at === getPos() ? gripped.by : null,
      };
    },
  });
}
