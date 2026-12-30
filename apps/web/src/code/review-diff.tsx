// A change under review: Monaco's DiffEditor, read-only, with the shared
// highlighter's colours, and a button on each hunk when one is given.

import { t } from "@loom/language";
import { useShownSide, useShownTheme } from "@loom/ui/lib/document-theme";
import { DiffEditor } from "@monaco-editor/react";
import type { editor } from "monaco-editor";
import { Suspense, use, useEffect, useState } from "react";
import { useEditorLayout } from "./editor-layout.ts";
import { HunkBars, useHunks, type HunkAction } from "./hunk-bars.tsx";
import { editorLook, editorTheme, languageOf, monacoReady, restoreSharedHovers } from "./monaco.ts";
import { useWideScreen } from "../shell/use-wide-screen.ts";

export interface ReviewDiffProps {
  /** The file's path, which names both sides. */
  path: string;
  /**
   * A prefix for the editor models' paths, so two views of one file's
   * changes keep apart models (such as a draft's); none by default.
   */
  scope?: string;
  original: string;
  modified: string;
  /** Picked by the file's name when absent, as a file tab's is. */
  language?: string;
  /** Side by side (the default) or one column. */
  sideBySide?: boolean;
  /** A button on each hunk, such as Stage hunk; none when absent. */
  hunkAction?: HunkAction;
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
  scope,
  original,
  modified,
  language,
  sideBySide = true,
  hunkAction,
}: ReviewDiffProps) {
  // Suspends only while Monaco is first being set up.
  use(monacoReady());
  const shownSide = useShownSide();
  const theme = useShownTheme();
  const wide = useWideScreen();
  // Busy until the editor has mounted, for stories, shots and tests that wait on it.
  const [diffEditor, setDiffEditor] = useState<editor.IStandaloneDiffEditor | null>(null);
  useEditorLayout(diffEditor);
  const hunks = useHunks(diffEditor, hunkAction !== undefined);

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
      [diffEditor.getOriginalEditor(), t("code.original", { path })],
      [diffEditor.getModifiedEditor(), t("code.changed", { path })],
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

  return (
    <div data-code-surface="review-diff" aria-busy={diffEditor === null} className="h-full">
      <DiffEditor
        onMount={(mounted) => {
          restoreSharedHovers();
          setDiffEditor(mounted);
        }}
        originalModelPath={`${scope ? `${scope}/` : ""}original/${path}`}
        modifiedModelPath={`${scope ? `${scope}/` : ""}modified/${path}`}
        original={original}
        modified={modified}
        language={language ?? languageOf(path)}
        theme={editorTheme(theme, shownSide)}
        options={{
          ...editorLook(wide, theme),
          diffWordWrap: wide ? "off" : "on",
          renderOverviewRuler: false,
          readOnly: true,
          originalEditable: false,
          renderSideBySide: sideBySide && wide,
          // Side by side means side by side, even in a narrow group; a phone has one column.
          useInlineViewWhenSpaceIsLimited: false,
          // A hunk acted on must hold every change of its lines, whitespace too.
          ignoreTrimWhitespace: hunkAction === undefined,
        }}
      />
      {diffEditor && hunkAction && (
        <HunkBars diffEditor={diffEditor} hunks={hunks} action={hunkAction} wide={wide} />
      )}
    </div>
  );
}
