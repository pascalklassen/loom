// The one Shiki highlighter (docs/decisions/ui-and-editor.md): markdown code
// blocks, and Monaco through @shikijs/monaco. It uses Shiki's JavaScript regex
// engine, not the WebAssembly one, so the CSP needs no 'wasm-unsafe-eval'.

import { createHighlighterCore, type HighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { loomThemes } from "./loom-themes.ts";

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
      themes: loomThemes,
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

/** `lang` if the highlighter knows it (by name or alias), else plain text. */
export function knownLanguage(highlighter: HighlighterCore, lang: string | undefined): string {
  if (!lang) return "text";
  return highlighter.getLoadedLanguages().includes(lang) ? lang : "text";
}
