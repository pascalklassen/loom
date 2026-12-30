// Monaco, set up once: the bundled module, never a CDN; workers from Vite
// `?worker` imports; TS and JS diagnostics off, since a sandboxed worker can't
// resolve project imports; JSON, CSS and HTML language services off; and Shiki
// as the tokenizer and theme source.

// First, as Monaco reads its own words while it loads.
// oxlint-disable-next-line import/no-unassigned-import
import "./monaco-words.ts";
import { loader } from "@monaco-editor/react";
import { shikiToMonaco } from "@shikijs/monaco";
import * as monaco from "monaco-editor";
import type { HighlighterCore } from "shiki/core";
// Vite turns `?worker` into a default-exported Worker constructor, which the
// linter can't see in the source module.
// oxlint-disable-next-line import/default
import EditorWorkerConstructor from "./editor.worker.ts?worker";
// oxlint-disable-next-line import/default
import TsWorkerConstructor from "monaco-editor/language/typescript/ts.worker?worker";
import { onThemeChange, shownSide, shownTheme } from "@loom/ui/lib/document-theme";
import type { Side, Theme } from "@loom/ui/lib/theme";
import { codeThemeNames } from "./code-themes.ts";
import { loadHighlighter, taughtThemes } from "./highlighter.ts";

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
 * What every editor of Loom has alike: the theme's font for code, line numbers, but no minimap, folding or
 * sticky scroll, and no second set of marks beside the scrollbar. On a phone
 * lines wrap.
 */
export function editorLook(wide: boolean, theme: Theme) {
  return {
    ...theme.codeFont,
    minimap: { enabled: false },
    folding: false,
    stickyScroll: { enabled: false },
    overviewRulerLanes: 0,
    overviewRulerBorder: false,
    hideCursorInOverviewRuler: true,
    scrollBeyondLastLine: false,
    renderLineHighlight: "none",
    lineNumbersMinChars: wide ? 4 : 3,
    wordWrap: wide ? "off" : "on",
    padding: { top: 8, bottom: 8 },
    automaticLayout: true,
  } as const;
}

/** Monaco's own functions, which `shikiToMonaco` wraps anew for each theme. */
const { create, setTheme } = monaco.editor;

/**
 * Teaches Monaco the colours of the theme that shows. `shikiToMonaco` takes the
 * highlighter's themes as they are when it is called, so it is called again for
 * another theme, with Monaco as it was before it.
 */
function followTheme(highlighter: HighlighterCore): void {
  const names = taughtThemes(highlighter, shownTheme());
  Object.assign(monaco.editor, { create, setTheme });
  const shown = { ...highlighter, getLoadedThemes: () => Object.values(names) };
  // @shikijs/monaco is typed against monaco-editor-core, the same API.
  shikiToMonaco(shown, monaco as never);
  monaco.editor.setTheme(names[shownSide()]);
}

/** What Monaco calls the code colours of a theme's side. */
export const editorTheme = (theme: Theme, side: Side) => codeThemeNames(theme)[side];

async function setUp(): Promise<typeof monaco> {
  const highlighter = await loadHighlighter();
  for (const id of highlighter.getLoadedLanguages()) monaco.languages.register({ id });
  followTheme(highlighter);
  onThemeChange(() => followTheme(highlighter));
  // Monaco measures glyphs once; measure after the font is in.
  const { fontSize, fontFamily } = shownTheme().codeFont;
  await document.fonts.load(`${fontSize}px ${fontFamily}`);
  monaco.editor.remeasureFonts();
  return monaco;
}

let ready: Promise<typeof monaco> | null = null;
let readyMonaco: typeof monaco | null = null;

/**
 * Resolves once Monaco highlights with Loom's themes. Always the same
 * promise, marked fulfilled as React's `use()` reads it, so a component that
 * calls `use(monacoReady())` on every render suspends only while Monaco is
 * first being set up.
 */
export function monacoReady(): Promise<typeof monaco> {
  if (!ready) {
    const settling = setUp().then((instance) => {
      readyMonaco = instance;
      Object.assign(settling, { status: "fulfilled", value: instance });
      return instance;
    });
    ready = settling;
  }
  return ready;
}

/**
 * The language Monaco gives a file by its name, as an editor's model does
 * when it is given none: a known file name first, then the longest known
 * extension; "plaintext" when nothing fits. A diff editor needs it said,
 * since @monaco-editor/react's DiffEditor falls back to plain text.
 */
export function languageOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  let found = { id: "plaintext", length: 0 };
  for (const language of monaco.languages.getLanguages()) {
    if (language.filenames?.some((filename) => filename.toLowerCase() === name)) return language.id;
    for (const extension of language.extensions ?? []) {
      const ending = extension.toLowerCase();
      if (name.endsWith(ending) && ending.length > found.length) {
        found = { id: language.id, length: ending.length };
      }
    }
  }
  return found.id;
}

/**
 * Points Monaco's shared hover factory back at its global services. Each
 * standalone editor sets that factory to the services it was built with, and
 * a diff editor builds its two sides with services of its own, which go when
 * it is disposed: a suggest or hover widget made after that, in any editor,
 * threw "InstantiationService has been disposed". An editor built and
 * dropped at once, with the global services, sets the factory back. Called
 * after each diff editor is built.
 */
export function restoreSharedHovers(): void {
  monaco.editor.create(document.createElement("div")).dispose();
}

/** Monaco if it is set up, else null (and setting up starts). */
export function peekMonaco(): typeof monaco | null {
  if (!readyMonaco) void monacoReady();
  return readyMonaco;
}
