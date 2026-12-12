// Monaco lays itself out again when the host it sits in is resized or moved
// (docs/decisions/ui-and-editor.md, Monaco). In the workbench, dockview says
// when: its panel's size, group or visibility changed. Elsewhere (a phone)
// there is no dockview, and Monaco's own resize observer is enough.

import { createContext, use, useEffect } from "react";

/** Calls `listener` whenever the editor's host was resized or moved; returns the unsubscribe. */
export type OnHostChange = (listener: () => void) => () => void;

export const EditorHostContext = createContext<OnHostChange | null>(null);

/** Lays `editor` out again, a frame after its host changed. */
export function useEditorLayout(editor: { layout(): void } | null): void {
  const onHostChange = use(EditorHostContext);
  useEffect(() => {
    if (!editor || !onHostChange) return;
    let frame = 0;
    const unsubscribe = onHostChange(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => editor.layout());
    });
    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();
    };
  }, [editor, onHostChange]);
}
