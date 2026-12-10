// A change under review: Monaco's DiffEditor, read-only, with the shared
// highlighter's colours.

import { useDocumentTheme } from "@loom/ui/lib/document-theme";
import { DiffEditor } from "@monaco-editor/react";
import type { editor } from "monaco-editor";
import { Suspense, use, useEffect, useState } from "react";
import { loomThemeNames } from "./loom-themes.ts";
import { editorFont, monacoReady, peekMonaco } from "./monaco.ts";

export interface ReviewDiffProps {
  path: string;
  original: string;
  modified: string;
  language?: string;
  /** Side by side (the default) or one column. */
  sideBySide?: boolean;
  /** Called with the lines selected on the changed side, or null when none are. */
  onSelectLines?: (lines: LineRange | null) => void;
  /** Lines on the changed side to mark, such as those with review notes. */
  markedLines?: readonly LineRange[];
}

/** Lines of a file, from 1, both ends included. */
export interface LineRange {
  startLine: number;
  endLine: number;
}

/** Fills its parent's height. */
export function ReviewDiff(props: ReviewDiffProps) {
  return (
    <Suspense fallback={<div aria-busy="true" className="h-full bg-background" />}>
      <ReadyReviewDiff {...props} />
    </Suspense>
  );
}

function ReadyReviewDiff({
  path,
  original,
  modified,
  language,
  sideBySide = true,
  onSelectLines,
  markedLines,
}: ReviewDiffProps) {
  // Suspends only while Monaco is first being set up.
  if (!peekMonaco()) use(monacoReady());
  const theme = useDocumentTheme();
  // Busy until the editor has mounted, for stories, shots and tests that wait on it.
  const [diffEditor, setDiffEditor] = useState<editor.IStandaloneDiffEditor | null>(null);

  // On unmount @monaco-editor/react disposes both models before the diff
  // editor, and Monaco throws "TextModel got disposed before DiffEditorWidget
  // model got reset". This cleanup runs first (React unmounts parents before
  // children): it detaches the models and disposes them, so the library finds
  // none and disposes only the editor.
  useEffect(() => {
    if (!diffEditor) return;
    return () => {
      const models = diffEditor.getModel();
      diffEditor.setModel(null);
      models?.original.dispose();
      models?.modified.dispose();
    };
  }, [diffEditor]);

  // Each side's text input needs a name (axe: aria-input-field-name). Monaco
  // 0.58 resets both to "" on its own options updates (right after it is
  // built, and when it switches between side by side and one column), and
  // `originalAriaLabel` / `modifiedAriaLabel` don't survive them. So each
  // inner editor gets its name back whenever its configuration changes.
  useEffect(() => {
    if (!diffEditor) return;
    const named = [
      [diffEditor.getOriginalEditor(), `Original ${path}`],
      [diffEditor.getModifiedEditor(), `Changed ${path}`],
    ] as const;
    const subscriptions = named.map(([side, label]) => {
      const name = () => {
        if (side.getRawOptions().ariaLabel !== label) side.updateOptions({ ariaLabel: label });
      };
      name();
      return side.onDidChangeConfiguration(name);
    });
    return () => subscriptions.forEach((subscription) => subscription.dispose());
  }, [diffEditor, path]);

  useEffect(() => {
    if (!diffEditor || !onSelectLines) return;
    const modifiedEditor = diffEditor.getModifiedEditor();
    const subscription = modifiedEditor.onDidChangeCursorSelection(({ selection }) => {
      // A bare cursor counts as its line only after a click in the text.
      const empty = selection.isEmpty();
      onSelectLines(
        empty && !modifiedEditor.hasTextFocus()
          ? null
          : {
              startLine: selection.startLineNumber,
              // A selection that ends at the start of a line doesn't take that line.
              endLine:
                !empty &&
                selection.endColumn === 1 &&
                selection.endLineNumber > selection.startLineNumber
                  ? selection.endLineNumber - 1
                  : selection.endLineNumber,
            },
      );
    });
    return () => subscription.dispose();
  }, [diffEditor, onSelectLines]);

  useEffect(() => {
    if (!diffEditor) return;
    const decorations = diffEditor.getModifiedEditor().createDecorationsCollection(
      (markedLines ?? []).map((lines) => ({
        range: {
          startLineNumber: lines.startLine,
          startColumn: 1,
          endLineNumber: lines.endLine,
          endColumn: 1,
        },
        options: {
          isWholeLine: true,
          className: "loom-noted-line",
          linesDecorationsClassName: "loom-noted-gutter",
        },
      })),
    );
    return () => decorations.clear();
  }, [diffEditor, markedLines]);

  return (
    <div data-code-surface="review-diff" aria-busy={diffEditor === null} className="h-full">
      <DiffEditor
        onMount={(mounted) => setDiffEditor(mounted)}
        originalModelPath={`original/${path}`}
        modifiedModelPath={`modified/${path}`}
        original={original}
        modified={modified}
        language={language}
        theme={loomThemeNames[theme]}
        options={{
          ...editorFont,
          readOnly: true,
          originalEditable: false,
          renderSideBySide: sideBySide,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          renderLineHighlight: "none",
          automaticLayout: true,
        }}
      />
    </div>
  );
}
