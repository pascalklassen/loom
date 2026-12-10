// A tool call's file edit as a diff, through @pierre/diffs
// (docs/decisions/ui-and-editor.md: one Monaco per message is too heavy).
// @pierre/diffs runs its own Shiki on the JavaScript regex engine; it gets the
// Loom themes, so its colours match every other code surface.

import { useDocumentTheme } from "@loom/ui/lib/document-theme";
import { linearSrgbOf, linearToHex, over } from "@loom/ui/lib/oklch";
import { syntaxPalettes } from "@loom/ui/lib/syntax-palette";
import { registerCustomTheme } from "@pierre/diffs";
import { MultiFileDiff } from "@pierre/diffs/react";
import type { ToolEdit } from "@loom/contract";
import type { CSSProperties } from "react";
import { loomThemeNames, loomThemes } from "../code/loom-themes.ts";

for (const theme of loomThemes) {
  registerCustomTheme(theme.name!, async () => theme);
}

/**
 * The palette's diff fills, the ones Monaco draws, in place of @pierre/diffs'
 * own tints (mixed from the added and removed colours, under which code fails
 * WCAG AA). Opaque, already laid over the background: @pierre/diffs mixes the
 * line colour in Lab, which a translucent one wouldn't survive.
 */
function diffFills(mode: "light" | "dark"): CSSProperties {
  const palette = syntaxPalettes[mode];
  const background = linearSrgbOf(palette.background);
  const fills = (kind: "inserted" | "deleted") => {
    const line = over(palette[`${kind}Line`], background);
    return { line: linearToHex(line), word: linearToHex(over(palette[`${kind}Text`], line)) };
  };
  const [addition, deletion] = [fills("inserted"), fills("deleted")];
  return {
    "--diffs-bg-addition-override": addition.line,
    "--diffs-bg-addition-number-override": addition.line,
    "--diffs-bg-addition-emphasis-override": addition.word,
    "--diffs-bg-deletion-override": deletion.line,
    "--diffs-bg-deletion-number-override": deletion.line,
    "--diffs-bg-deletion-emphasis-override": deletion.word,
  } as CSSProperties;
}

const fillsByTheme = { light: diffFills("light"), dark: diffFills("dark") };

export function EditDiff({ edit }: { edit: ToolEdit }) {
  const theme = useDocumentTheme();
  return (
    <div
      data-code-surface="edit-diff"
      style={fillsByTheme[theme]}
      className="overflow-hidden rounded-lg border"
    >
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
