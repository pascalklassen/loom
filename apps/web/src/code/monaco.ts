// Monaco, set up once (docs/decisions/ui-and-editor.md): the bundled module,
// never a CDN; workers from Vite `?worker` imports; TS and JS diagnostics off,
// since a sandboxed worker can't resolve project imports; JSON, CSS and HTML
// language services off; and Shiki as the tokenizer and theme source.

import { loader } from "@monaco-editor/react";
import { shikiToMonaco } from "@shikijs/monaco";
import * as monaco from "monaco-editor";
// Vite turns `?worker` into a default-exported Worker constructor, which the
// linter can't see in the source module.
// oxlint-disable-next-line import/default
import EditorWorkerConstructor from "monaco-editor/editor/editor.worker?worker";
// oxlint-disable-next-line import/default
import TsWorkerConstructor from "monaco-editor/language/typescript/ts.worker?worker";
import { loadHighlighter } from "./highlighter.ts";

self.MonacoEnvironment = {
  getWorker: (_workerId, label) =>
    label === "typescript" || label === "javascript"
      ? new TsWorkerConstructor()
      : new EditorWorkerConstructor(),
};

const noDiagnostics = {
  noSemanticValidation: true,
  noSyntaxValidation: true,
  noSuggestionDiagnostics: true,
};
monaco.typescript.typescriptDefaults.setDiagnosticsOptions(noDiagnostics);
monaco.typescript.javascriptDefaults.setDiagnosticsOptions(noDiagnostics);

// JSON's, CSS's and HTML's language services run in workers of their own,
// which Loom doesn't ship: on the editor's worker they failed with "Missing
// requestHandler". Shiki colours those files; nothing else is wanted from
// them, so every service is off and no worker is asked for.
for (const defaults of [
  monaco.json.jsonDefaults,
  monaco.css.cssDefaults,
  monaco.css.lessDefaults,
  monaco.css.scssDefaults,
  monaco.html.htmlDefaults,
  monaco.html.handlebarDefaults,
  monaco.html.razorDefaults,
]) {
  defaults.setModeConfiguration({});
}

loader.config({ monaco });

/**
 * The editor font: the mono family code blocks use too, half a pixel above the
 * 13 px body so code stays readable at the workbench's density.
 */
export const editorFont = {
  fontFamily: "'JetBrains Mono Variable', ui-monospace, monospace",
  fontSize: 13.5,
  lineHeight: 22,
};

async function setUp(): Promise<typeof monaco> {
  const highlighter = await loadHighlighter();
  for (const id of highlighter.getLoadedLanguages()) monaco.languages.register({ id });
  // @shikijs/monaco is typed against monaco-editor-core, the same API.
  shikiToMonaco(highlighter, monaco as never);
  // Monaco measures glyphs once; measure after the font is in.
  await document.fonts.load(`${editorFont.fontSize}px ${editorFont.fontFamily}`);
  monaco.editor.remeasureFonts();
  return monaco;
}

let ready: Promise<typeof monaco> | null = null;
let readyMonaco: typeof monaco | null = null;

/** Resolves once Monaco highlights with Loom's themes. */
export function monacoReady(): Promise<typeof monaco> {
  ready ??= setUp().then((instance) => (readyMonaco = instance));
  return ready;
}

/** Monaco if it is set up, else null (and setting up starts). */
export function peekMonaco(): typeof monaco | null {
  if (!readyMonaco) void monacoReady();
  return readyMonaco;
}
