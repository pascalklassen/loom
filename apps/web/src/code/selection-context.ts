// An editor selection as agent context (docs/decisions/ui-and-editor.md,
// Context chips): the editor's menu adds the selected lines to the Agent
// panel's composer, and a small grip at the selection's end drags them there
// (or adds them on a click). Monaco's own selection drags never leave the
// editor, so the grip is a native drag source carrying Loom's selection type.

import type { editor as MonacoEditor } from "monaco-editor";
import { useEffect } from "react";
import type { SelectionDrag } from "../chats/context-drop.ts";
import { addToAgentContext } from "../workbench/agent-context.ts";
import { loomSelectionType } from "../workbench/drops.ts";
import { peekMonaco } from "./monaco.ts";

/** Lucide's message-square-plus, drawn into the grip. */
const gripIcon =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v6"/><path d="M9 10h6"/></svg>';

/** The lines the editor's selection covers; null when nothing is selected. */
function selectedLines(
  editor: MonacoEditor.ICodeEditor,
  path: string,
): (SelectionDrag & { words: string }) | null {
  const selection = editor.getSelection();
  if (!selection || selection.isEmpty()) return null;
  const start = selection.startLineNumber;
  // A selection that ends at a line's start doesn't take that line.
  const end =
    selection.endColumn === 1 && selection.endLineNumber > start
      ? selection.endLineNumber - 1
      : selection.endLineNumber;
  const words = start === end ? `line ${start}` : `lines ${start}–${end}`;
  return { path, start, end, words };
}

function addLines(lines: SelectionDrag): void {
  addToAgentContext([{ kind: "lines", path: lines.path, start: lines.start, end: lines.end }]);
}

/**
 * Offers the selection of `editor`, a view of the checkout's `path`, to the
 * agent: an editor menu item, and a grip that drags it.
 */
export function useSelectionContext(
  editor: MonacoEditor.IStandaloneCodeEditor | null,
  path: string | undefined,
): void {
  useEffect(() => {
    const monaco = peekMonaco();
    if (!editor || !path || !monaco) return;
    const action = editor.addAction({
      id: "loom.addSelectionToAgentContext",
      label: "Add the selection to the agent context",
      contextMenuGroupId: "navigation",
      contextMenuOrder: 0,
      precondition: "editorHasSelection",
      run: () => {
        const lines = selectedLines(editor, path);
        if (lines) addLines(lines);
      },
    });

    const grip = document.createElement("button");
    grip.type = "button";
    grip.draggable = true;
    // The keyboard has the editor's menu item; the grip is for the pointer.
    grip.tabIndex = -1;
    grip.dataset.selectionGrip = "";
    grip.className =
      "flex size-6 cursor-grab items-center justify-center rounded-md border bg-popover text-popover-foreground shadow-sm hover:bg-accent";
    grip.innerHTML = gripIcon;
    grip.addEventListener("click", () => {
      const lines = selectedLines(editor, path);
      if (lines) addLines(lines);
    });
    grip.addEventListener("dragstart", (event) => {
      const lines = selectedLines(editor, path);
      if (!lines || !event.dataTransfer) return;
      const { words: _words, ...dragged } = lines;
      event.dataTransfer.setData(loomSelectionType, JSON.stringify(dragged));
      event.dataTransfer.effectAllowed = "copy";
    });

    let position: { lineNumber: number; column: number } | null = null;
    const widget: MonacoEditor.IContentWidget = {
      // Monaco leaves presses on it alone, so the browser starts the drag.
      suppressMouseDown: true,
      getId: () => "loom.selectionGrip",
      getDomNode: () => grip,
      getPosition: () =>
        position && {
          position,
          preference: [
            monaco.editor.ContentWidgetPositionPreference.BELOW,
            monaco.editor.ContentWidgetPositionPreference.ABOVE,
          ],
        },
    };
    editor.addContentWidget(widget);
    const follow = () => {
      const lines = selectedLines(editor, path);
      const selection = editor.getSelection();
      position = lines && selection ? selection.getEndPosition() : null;
      const label = lines ? `Add ${lines.words} to the agent context` : "";
      grip.setAttribute("aria-label", label);
      grip.title = label ? `${label}, or drag them onto the composer` : "";
      grip.hidden = !lines;
      editor.layoutContentWidget(widget);
    };
    follow();
    const listener = editor.onDidChangeCursorSelection(follow);
    return () => {
      listener.dispose();
      editor.removeContentWidget(widget);
      action.dispose();
    };
  }, [editor, path]);
}
