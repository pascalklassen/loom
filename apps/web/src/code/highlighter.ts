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

let instance: HighlighterCore | null = null;
let loading: Promise<HighlighterCore> | null = null;

export function loadHighlighter(): Promise<HighlighterCore> {
  loading ??= createHighlighterCore({
    themes: loomThemes,
    langs: languages,
    engine: createJavaScriptRegexEngine(),
  }).then((highlighter) => (instance = highlighter));
  return loading;
}

/** The highlighter if it has loaded, else null (and loading starts). */
export function peekHighlighter(): HighlighterCore | null {
  if (!instance) void loadHighlighter();
  return instance;
}

/** `lang` if the highlighter knows it (by name or alias), else plain text. */
export function knownLanguage(highlighter: HighlighterCore, lang: string | undefined): string {
  if (!lang) return "text";
  return highlighter.getLoadedLanguages().includes(lang) ? lang : "text";
}
