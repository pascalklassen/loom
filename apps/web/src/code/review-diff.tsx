// A change under review: Monaco's DiffEditor, read-only, with the shared
// highlighter's colours.

import { useDocumentTheme } from "@loom/ui/lib/document-theme";
import { DiffEditor } from "@monaco-editor/react";
import { Suspense, use, useState } from "react";
import { loomThemeNames } from "./loom-themes.ts";
import { editorFont, monacoReady, peekMonaco } from "./monaco.ts";

export interface ReviewDiffProps {
  path: string;
  original: string;
  modified: string;
  language?: string;
  /** Side by side (the default) or one column. */
  sideBySide?: boolean;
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
}: ReviewDiffProps) {
  // Suspends only while Monaco is first being set up.
  if (!peekMonaco()) use(monacoReady());
  const theme = useDocumentTheme();
  // Busy until the editor has mounted, for fixtures and tests that wait on it.
  const [mounted, setMounted] = useState(false);
  return (
    <div data-code-surface="review-diff" aria-busy={!mounted} className="h-full">
      <DiffEditor
        onMount={() => setMounted(true)}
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
