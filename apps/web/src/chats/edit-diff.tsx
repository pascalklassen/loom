// A tool call's file edit as a diff, through @pierre/diffs
// (one Monaco per message is too heavy). @pierre/diffs runs its own Shiki on
// the JavaScript regex engine; it gets the Loom themes, so its colours match
// every other code surface.

import { useDocumentTheme } from "@loom/ui/lib/document-theme";
import { linearSrgbOf, linearToHex, over } from "@loom/ui/lib/colour";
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
 * Loom's diff fills, the ones Monaco draws, in place of @pierre/diffs' own tints
 * (mixed from the added and removed colours, under which code fails WCAG AA).
 * Opaque: @pierre/diffs mixes the line colour in Lab, which a translucent one
 * wouldn't survive, so a changed word's fill is laid over its line's here.
 */
function diffFills(mode: "light" | "dark"): CSSProperties {
  const palette = syntaxPalettes[mode];
  const word = (kind: "inserted" | "deleted") =>
    linearToHex(over(palette[`${kind}Text`], linearSrgbOf(palette[`${kind}Line`])));
  return {
    "--diffs-bg-addition-override": palette.insertedLine,
    "--diffs-bg-addition-number-override": palette.insertedLine,
    "--diffs-bg-addition-emphasis-override": word("inserted"),
    "--diffs-bg-deletion-override": palette.deletedLine,
    "--diffs-bg-deletion-number-override": palette.deletedLine,
    "--diffs-bg-deletion-emphasis-override": word("deleted"),
    // The mark of a changed file in the diff's header, blue unless told.
    "--diffs-modified-color-override": "var(--modified)",
  } as CSSProperties;
}

/**
 * A changed line's edge, 3 px in its own colour: @pierre/diffs would draw it in
 * the colour of its text.
 */
const edges = `
  [data-indicators="bars"] [data-column-number][data-line-type="change-addition"]::before {
    width: 3px;
    background: var(--added-edge);
  }
  [data-indicators="bars"] [data-column-number][data-line-type="change-deletion"]::before {
    width: 3px;
    background: var(--removed-edge);
  }
`;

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
          unsafeCSS: edges,
        }}
      />
    </div>
  );
}
