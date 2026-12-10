// Loom's Shiki themes, built from the syntax palette. Shiki colours markdown
// code blocks directly and Monaco through @shikijs/monaco, so one theme gives
// every code surface the same colours.

import { oklchToHex } from "@loom/ui/lib/oklch";
import { type SyntaxPalette, syntaxPalettes } from "@loom/ui/lib/syntax-palette";
import type { ThemeRegistration } from "shiki/core";

export const loomThemeNames = { light: "loom-light", dark: "loom-dark" } as const;

const rule = (scope: string[], foreground: string, fontStyle?: string) => ({
  scope,
  settings: fontStyle ? { foreground, fontStyle } : { foreground },
});

function theme(mode: "light" | "dark"): ThemeRegistration {
  const palette: Record<keyof SyntaxPalette, string> = Object.fromEntries(
    Object.entries(syntaxPalettes[mode]).map(([key, value]) => [key, oklchToHex(value)]),
  ) as Record<keyof SyntaxPalette, string>;

  return {
    name: loomThemeNames[mode],
    type: mode,
    fg: palette.foreground,
    bg: palette.background,
    colors: {
      "editor.background": palette.background,
      "editor.foreground": palette.foreground,
      "editorLineNumber.foreground": palette.mutedForeground,
      "editorLineNumber.activeForeground": palette.foreground,
      "editor.lineHighlightBackground": palette.muted,
      "editor.lineHighlightBorder": palette.muted,
      "editor.selectionBackground": palette.selection,
      "editorCursor.foreground": palette.foreground,
      "editorIndentGuide.background1": palette.border,
      "editorWhitespace.foreground": palette.border,
      "editorGutter.background": palette.background,
      "editorWidget.background": palette.popover,
      "editorWidget.border": palette.border,
      "editorOverviewRuler.border": palette.border,
      "scrollbarSlider.background": `${palette.mutedForeground}33`,
      "scrollbarSlider.hoverBackground": `${palette.mutedForeground}55`,
      "scrollbarSlider.activeBackground": `${palette.mutedForeground}77`,
      "diffEditor.insertedTextBackground": palette.insertedText,
      "diffEditor.removedTextBackground": palette.deletedText,
      "diffEditor.insertedLineBackground": palette.insertedLine,
      "diffEditor.removedLineBackground": palette.deletedLine,
      "diffEditor.diagonalFill": palette.border,
      // @pierre/diffs takes its added and removed colours (the +1 −1 counts, the
      // change bars, the line tints) from these; its own red fails WCAG AA.
      "gitDecoration.addedResourceForeground": palette.inserted,
      "gitDecoration.deletedResourceForeground": palette.deleted,
      // Brackets read as punctuation, as in code blocks, even where Monaco
      // colours bracket pairs by depth.
      ...Object.fromEntries(
        [1, 2, 3, 4, 5, 6].map((level) => [
          `editorBracketHighlight.foreground${level}`,
          palette.punctuation,
        ]),
      ),
      "editorBracketHighlight.unexpectedBracket.foreground": palette.deleted,
    },
    tokenColors: [
      rule(["comment", "punctuation.definition.comment"], palette.comment, "italic"),
      rule(
        ["keyword", "storage", "storage.type", "storage.modifier", "keyword.control"],
        palette.keyword,
      ),
      rule(["keyword.operator", "punctuation", "meta.brace"], palette.punctuation),
      rule(
        ["string", "string.template", "punctuation.definition.string", "markup.inline.raw"],
        palette.string,
      ),
      rule(
        [
          "constant.numeric",
          "constant.language",
          "constant.character",
          "support.constant",
          "variable.other.constant",
        ],
        palette.number,
      ),
      rule(["entity.name.function", "support.function", "meta.function-call"], palette.function),
      rule(
        [
          "entity.name.type",
          "entity.name.class",
          "support.type",
          "support.class",
          "entity.other.inherited-class",
          "entity.other.attribute-name",
        ],
        palette.type,
      ),
      rule(
        [
          "variable.other.property",
          "variable.other.object.property",
          "support.type.property-name",
          "meta.object-literal.key",
        ],
        palette.property,
      ),
      rule(["string.regexp", "constant.character.escape"], palette.regexp),
      rule(["entity.name.tag"], palette.tag),
      rule(["markup.heading", "entity.name.section"], palette.keyword, "bold"),
      rule(["markup.bold"], palette.foreground, "bold"),
      rule(["markup.italic"], palette.foreground, "italic"),
      rule(["markup.inserted"], palette.inserted),
      rule(["markup.deleted"], palette.deleted),
      rule(["invalid"], palette.deleted),
    ],
  };
}

export const loomThemes = [theme("light"), theme("dark")];
