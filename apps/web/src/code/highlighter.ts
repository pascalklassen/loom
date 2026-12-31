// The one Shiki highlighter: markdown code blocks, and Monaco through
// @shikijs/monaco. It uses Shiki's JavaScript regex engine, not the WebAssembly
// one, so the CSP needs no 'wasm-unsafe-eval'.

import { createHighlighterCore, type HighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { shownTheme } from "@loom/ui/lib/document-theme";
import type { Theme } from "@loom/ui/lib/theme";
import { codeThemeNames, codeThemes } from "./code-themes.ts";

/** Languages loaded up front; an unknown one renders as plain text. */
const languages = [
  import("shiki/langs/typescript.mjs"),
  import("shiki/langs/tsx.mjs"),
  import("shiki/langs/javascript.mjs"),
  import("shiki/langs/jsx.mjs"),
  import("shiki/langs/json.mjs"),
  import("shiki/langs/css.mjs"),
  import("shiki/langs/html.mjs"),
  import("shiki/langs/markdown.mjs"),
  import("shiki/langs/shellscript.mjs"),
  import("shiki/langs/diff.mjs"),
  import("shiki/langs/yaml.mjs"),
  import("shiki/langs/toml.mjs"),
  import("shiki/langs/python.mjs"),
  import("shiki/langs/rust.mjs"),
  import("shiki/langs/go.mjs"),
  import("shiki/langs/sql.mjs"),
  import("shiki/langs/mermaid.mjs"),
];

let loading: Promise<HighlighterCore> | null = null;

/**
 * Resolves once the highlighter has loaded. Always the same promise, marked
 * fulfilled as React's `use()` reads it, so a component that calls
 * `use(loadHighlighter())` on every render suspends only while it first loads.
 */
export function loadHighlighter(): Promise<HighlighterCore> {
  if (!loading) {
    const settling = createHighlighterCore({
      themes: Object.values(codeThemes(shownTheme())),
      langs: languages,
      engine: createJavaScriptRegexEngine(),
    }).then((highlighter) => {
      Object.assign(settling, { status: "fulfilled", value: highlighter });
      return highlighter;
    });
    loading = settling;
  }
  return loading;
}

/** The names of `theme`'s two sides in the highlighter, which knows them from here on. */
export function taughtThemes(highlighter: HighlighterCore, theme: Theme) {
  const known = highlighter.getLoadedThemes();
  highlighter.loadThemeSync(
    ...Object.values(codeThemes(theme)).filter(({ name }) => !known.includes(name)),
  );
  return codeThemeNames(theme);
}

/** `lang` if the highlighter knows it (by name or alias), else plain text. */
export function knownLanguage(highlighter: HighlighterCore, lang: string | undefined): string {
  if (!lang) return "text";
  return highlighter.getLoadedLanguages().includes(lang) ? lang : "text";
}
