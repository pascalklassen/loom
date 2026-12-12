// A file in Monaco, highlighted by the shared Shiki highlighter: read-only,
// or editable when the caller takes the edits.

import { useDocumentTheme } from "@loom/ui/lib/document-theme";
import { Editor, type OnMount } from "@monaco-editor/react";
import { Suspense, use, useState } from "react";
import { useEditorLayout } from "./editor-layout.ts";
import { loomThemeNames } from "./loom-themes.ts";
import { editorFont, monacoReady, peekMonaco } from "./monaco.ts";

export interface FileViewProps {
  /** Shown to Monaco as the model's path; its extension picks nothing, `language` does. */
  path: string;
  code: string;
  language?: string;
  /** Makes the file editable: called with the whole text after each edit. */
  onChange?: (code: string) => void;
}

/** Fills its parent's height. */
export function FileView(props: FileViewProps) {
  return (
    <Suspense fallback={<div aria-busy="true" className="h-full bg-background" />}>
      <ReadyFileView {...props} />
    </Suspense>
  );
}

function ReadyFileView({ path, code, language, onChange }: FileViewProps) {
  const readOnly = onChange === undefined;
  // Suspends only while Monaco is first being set up.
  if (!peekMonaco()) use(monacoReady());
  const theme = useDocumentTheme();
  // Busy until the editor has mounted, for stories, shots and tests that wait on it.
  const [editor, setEditor] = useState<Parameters<OnMount>[0] | null>(null);
  const mounted = editor !== null;
  useEditorLayout(editor);
  return (
    <div
      data-code-surface="file-view"
      data-editable={readOnly ? undefined : true}
      aria-busy={!mounted}
      className="h-full"
    >
      <Editor
        onMount={(mountedEditor) => setEditor(mountedEditor)}
        path={path}
        value={code}
        language={language}
        theme={loomThemeNames[theme]}
        onChange={onChange && ((value) => onChange(value ?? ""))}
        options={{
          ...editorFont,
          readOnly,
          domReadOnly: readOnly,
          // Loom opens a dropped file instead (docs/decisions/ui-and-editor.md, Monaco).
          dropIntoEditor: { enabled: false },
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          renderLineHighlight: "none",
          automaticLayout: true,
        }}
      />
    </div>
  );
}
