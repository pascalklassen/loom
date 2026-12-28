// The Shiki themes of a theme's two sides, built from its syntax palettes.
// Shiki colours markdown code blocks directly and Monaco through
// @shikijs/monaco, so one theme gives every code surface the same colours.

import { toHex } from "@loom/ui/lib/colour";
import type { Side, SyntaxPalette, Theme } from "@loom/ui/lib/theme";
import type { ThemeRegistration } from "shiki/core";

const rule = (scope: string[], foreground: string, fontStyle?: string) => ({
  scope,
  settings: fontStyle ? { foreground, fontStyle } : { foreground },
});

/** The code themes made so far, by their colours: Shiki and Monaco know one by its name for good. */
const made = new Map<string, NamedTheme>();
type NamedTheme = ThemeRegistration & { name: string };

/** Both sides of `theme` for Shiki. The same colours are the same theme, under the same name. */
export function codeThemes(theme: Theme): Record<Side, NamedTheme> {
  const of = (side: Side) => {
    const key = side + JSON.stringify(theme[side].code);
    let known = made.get(key);
    if (!known)
      made.set(key, (known = codeTheme(`loom-${side}-${made.size}`, side, theme[side].code)));
    return known;
  };
  return { light: of("light"), dark: of("dark") };
}

/** Their names, for Shiki's two themes at once. */
export function codeThemeNames(theme: Theme): Record<Side, string> {
  const { light, dark } = codeThemes(theme);
  return { light: light.name, dark: dark.name };
}

function codeTheme(name: string, side: Side, colours: SyntaxPalette): NamedTheme {
  const palette: Record<keyof SyntaxPalette, string> = Object.fromEntries(
    Object.entries(colours).map(([key, value]) => [key, toHex(value)]),
  ) as Record<keyof SyntaxPalette, string>;

  return {
    name,
    type: side,
    fg: palette.foreground,
    bg: palette.background,
    colors: {
      "editor.background": palette.background,
      "editor.foreground": palette.foreground,
      "editorLineNumber.foreground": palette.mutedForeground,
      "editorLineNumber.activeForeground": palette.strong,
      "editor.lineHighlightBackground": palette.muted,
      "editor.lineHighlightBorder": palette.muted,
      "editor.selectionBackground": palette.selection,
      "editorCursor.foreground": palette.foreground,
      "editorIndentGuide.background1": palette.border,
      "editorWhitespace.foreground": palette.border,
      "editorGutter.background": palette.background,
      "editorWidget.background": palette.popover,
      "editorWidget.border": palette.border,
      // What Monaco floats over the code looks as Loom's own menus do.
      "editorHoverWidget.background": palette.popover,
      "editorHoverWidget.border": palette.border,
      "editorSuggestWidget.background": palette.popover,
      "editorSuggestWidget.border": palette.border,
      "editorSuggestWidget.foreground": palette.strong,
      "editorSuggestWidget.selectedBackground": palette.chosen,
      "editorSuggestWidget.selectedForeground": palette.strong,
      "editorSuggestWidget.selectedIconForeground": palette.strong,
      "editorSuggestWidget.highlightForeground": palette.link,
      "editorSuggestWidget.focusHighlightForeground": palette.link,
      "menu.background": palette.popover,
      "menu.foreground": palette.strong,
      "menu.border": palette.border,
      "menu.separatorBackground": palette.border,
      "menu.selectionBackground": palette.chosen,
      "menu.selectionForeground": palette.strong,
      "list.hoverBackground": palette.accent,
      focusBorder: palette.link,
      "editorOverviewRuler.border": palette.border,
      "scrollbarSlider.background": `${palette.mutedForeground}33`,
      "scrollbarSlider.hoverBackground": `${palette.mutedForeground}55`,
      "scrollbarSlider.activeBackground": `${palette.mutedForeground}77`,
      "diffEditor.insertedTextBackground": palette.insertedText,
      "diffEditor.removedTextBackground": palette.deletedText,
      "diffEditor.insertedLineBackground": palette.insertedLine,
      "diffEditor.removedLineBackground": palette.deletedLine,
      // The gutter carries a changed line's edge (globals.css draws it) over the same fill.
      "diffEditorGutter.insertedLineBackground": palette.insertedLine,
      "diffEditorGutter.removedLineBackground": palette.deletedLine,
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
