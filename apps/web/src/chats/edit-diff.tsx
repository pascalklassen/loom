// A tool call's file edit as a diff, through @pierre/diffs
// (docs/decisions/ui-and-editor.md: one Monaco per message is too heavy).
// @pierre/diffs runs its own Shiki on the JavaScript regex engine; it gets the
// Loom themes, so its colours match every other code surface.

import { useDocumentTheme } from "@loom/ui/lib/document-theme";
import { registerCustomTheme } from "@pierre/diffs";
import { MultiFileDiff } from "@pierre/diffs/react";
import type { ToolEdit } from "@loom/contract";
import { loomThemeNames, loomThemes } from "../code/loom-themes.ts";

for (const theme of loomThemes) {
  registerCustomTheme(theme.name!, async () => theme);
}

export function EditDiff({ edit }: { edit: ToolEdit }) {
  const theme = useDocumentTheme();
  return (
    <div data-code-surface="edit-diff" className="overflow-hidden rounded-lg border">
      <MultiFileDiff
        oldFile={{ name: edit.path, contents: edit.oldText }}
        newFile={{ name: edit.path, contents: edit.newText }}
        disableWorkerPool
        options={{
          theme: loomThemeNames,
          themeType: theme,
          diffStyle: "unified",
          overflow: "wrap",
        }}
      />
    </div>
  );
}
