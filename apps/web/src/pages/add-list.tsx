// The list of blocks that "/" and "+" open under the caret (block-editing.ts).

import { useEditorState, type Editor } from "@tiptap/react";
import type { RefObject } from "react";
import { addingIn, addListId, addOptionId, pick, pointAt } from "./block-editing.ts";
import { kindsFor } from "./block-kinds.ts";
import { CaretList } from "./caret-list.tsx";

export function AddList({
  editor,
  frame,
}: {
  editor: Editor;
  /** What it is placed in. */
  frame: RefObject<HTMLDivElement | null>;
}) {
  const adding = useEditorState({ editor, selector: (now) => addingIn(now.editor.state) });
  if (!adding) return null;
  const kinds = kindsFor(adding.words);
  return (
    <CaretList
      editor={editor}
      frame={frame}
      from={adding.from}
      at={adding.at}
      id={addListId}
      label="Add a block"
      options={kinds.map((kind) => ({
        id: addOptionId(kind),
        content: (
          <>
            <kind.sign aria-hidden />
            {kind.name}
          </>
        ),
      }))}
      onPoint={(at) => pointAt(editor.view, at)}
      onPick={(at) => pick(editor.view, kinds[at]!)}
    >
      {kinds.length === 0 && (
        <p role="status" className="px-2 py-1 text-muted-foreground">
          Nothing by that name.
        </p>
      )}
    </CaretList>
  );
}
