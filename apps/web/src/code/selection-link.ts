// "Copy link" for the lines selected in an editor, in the editor's own menu. The link
// has what the lines say with it (workbench/file-link.ts).

import { t } from "@loom/language";
import { saidByLines } from "@loom/pages";
import { useRouter } from "@tanstack/react-router";
import type { editor as MonacoEditor } from "monaco-editor";
import { useEffect } from "react";
import { copyFileLink } from "../workbench/file-link.ts";
import { useWorkbenchPlace } from "../workbench/place.ts";
import { selectedLines, type EditorStatus } from "./editor-status.ts";
import { peekMonaco } from "./monaco.ts";

/** What these lines of the file open under this model path say, for a link to keep; undefined where none is open. */
export function saidBy(model: string, { start, end }: NonNullable<EditorStatus["lines"]>) {
  const monaco = peekMonaco();
  const open = monaco?.editor.getModel(monaco.Uri.parse(model));
  return open ? saidByLines(open.getValue(), { from: start, to: end }) : undefined;
}

/** Offers a link to the selection of `editor`, which shows the checkout's `path` under `model`. */
export function useSelectionLink(
  editor: MonacoEditor.IStandaloneCodeEditor | null,
  path: string | undefined,
  model: string,
): void {
  const router = useRouter();
  const place = useWorkbenchPlace();
  useEffect(() => {
    if (!editor || !path || place.projectId === null) return;
    const action = editor.addAction({
      id: "loom.copyLinkToSelection",
      label: t("code.linkSelection"),
      contextMenuGroupId: "navigation",
      contextMenuOrder: 1,
      precondition: "editorHasSelection",
      run: () => {
        const lines = selectedLines(editor.getSelection());
        if (!lines) return;
        copyFileLink(router, place, {
          path,
          lines: { from: lines.start, to: lines.end },
          words: saidBy(model, lines),
        });
      },
    });
    return () => action.dispose();
  }, [editor, path, model, router, place]);
}
