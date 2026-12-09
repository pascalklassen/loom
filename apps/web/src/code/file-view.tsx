// A read-only file in Monaco, highlighted by the shared Shiki highlighter.

import { useDocumentTheme } from "@loom/ui/lib/document-theme";
import { Editor } from "@monaco-editor/react";
import { Suspense, use, useState } from "react";
import { loomThemeNames } from "./loom-themes.ts";
import { editorFont, monacoReady, peekMonaco } from "./monaco.ts";

export interface FileViewProps {
  /** Shown to Monaco as the model's path; its extension picks nothing, `language` does. */
  path: string;
  code: string;
  language?: string;
}

/** Fills its parent's height. */
export function FileView(props: FileViewProps) {
  return (
    <Suspense fallback={<div aria-busy="true" className="h-full bg-background" />}>
      <ReadyFileView {...props} />
    </Suspense>
  );
}

function ReadyFileView({ path, code, language }: FileViewProps) {
  // Suspends only while Monaco is first being set up.
  if (!peekMonaco()) use(monacoReady());
  const theme = useDocumentTheme();
  // Busy until the editor has mounted, for stories, shots and tests that wait on it.
  const [mounted, setMounted] = useState(false);
  return (
    <div data-code-surface="file-view" aria-busy={!mounted} className="h-full">
      <Editor
        onMount={() => setMounted(true)}
        path={path}
        value={code}
        language={language}
        theme={loomThemeNames[theme]}
        options={{
          ...editorFont,
          readOnly: true,
          domReadOnly: true,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          renderLineHighlight: "none",
          automaticLayout: true,
        }}
      />
    </div>
  );
}
