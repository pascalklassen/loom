// What the status line says about an open file's editor: the cursor's line and
// column, the indentation and the language.
// The cursor moves with every key, so this is a keyed store read through
// useSyncExternalStore: a write to one editor's key wakes only that key's
// readers. The key is the editor's model path.

import { t } from "@loom/language";
import type { editor, Selection } from "monaco-editor";
import { useEffect, useSyncExternalStore } from "react";
import { peekMonaco } from "./monaco.ts";

export interface EditorStatus {
  /** 1-based, as editors count. */
  line: number;
  column: number;
  /** How many characters are selected; 0 for none. */
  selected: number;
  /** The lines the selection covers; null when nothing is selected. */
  lines: { start: number; end: number } | null;
  /** "Spaces: 2" or "Tab size: 4". */
  indentation: string;
  /** The language's name, as Monaco knows it ("TypeScript"). */
  language: string;
}

const statuses = new Map<string, EditorStatus>();
const listeners = new Map<string, Set<() => void>>();

function wake(key: string): void {
  for (const listener of listeners.get(key) ?? []) listener();
}

export function setEditorStatus(key: string, status: EditorStatus): void {
  const old = statuses.get(key);
  if (old && JSON.stringify(old) === JSON.stringify(status)) return;
  statuses.set(key, status);
  wake(key);
}

export function clearEditorStatus(key: string): void {
  if (statuses.delete(key)) wake(key);
}

export function editorStatusOf(key: string): EditorStatus | undefined {
  return statuses.get(key);
}

/** The status of the editor whose model path is `key`; undefined while none is open. */
export function useEditorStatus(key: string | null): EditorStatus | undefined {
  return useSyncExternalStore(
    (listener) => {
      if (key === null) return () => {};
      const set = listeners.get(key) ?? new Set();
      listeners.set(key, set);
      set.add(listener);
      return () => {
        set.delete(listener);
        if (set.size === 0) listeners.delete(key);
      };
    },
    () => (key === null ? undefined : statuses.get(key)),
  );
}

/** The lines a selection covers; null when nothing is selected. */
export function selectedLines(selection: Selection | null): EditorStatus["lines"] {
  if (!selection || selection.isEmpty()) return null;
  const { startLineNumber: start, endLineNumber, endColumn } = selection;
  // A selection that ends at a line's start doesn't take that line.
  const end = endColumn === 1 && endLineNumber > start ? endLineNumber - 1 : endLineNumber;
  return { start, end };
}

/** Keeps the editor's status in the store under its model path while it is mounted. */
export function useReportEditorStatus(
  shown: editor.IStandaloneCodeEditor | null,
  key: string,
): void {
  useEffect(() => {
    if (!shown) return;
    const report = () => {
      const model = shown.getModel();
      const position = shown.getPosition();
      if (!model || !position) return;
      const options = model.getOptions();
      const selection = shown.getSelection();
      setEditorStatus(key, {
        line: position.lineNumber,
        column: position.column,
        selected: selection ? model.getValueLengthInRange(selection) : 0,
        lines: selectedLines(selection),
        indentation: options.insertSpaces
          ? t("code.spaces", { size: String(options.indentSize) })
          : t("code.tabSize", { size: String(options.tabSize) }),
        language: languageName(model.getLanguageId()),
      });
    };
    report();
    const subscriptions = [
      shown.onDidChangeCursorSelection(report),
      shown.onDidChangeModel(report),
      shown.onDidChangeModelLanguage(report),
      shown.onDidChangeModelOptions(report),
    ];
    return () => {
      subscriptions.forEach((subscription) => subscription.dispose());
      clearEditorStatus(key);
    };
  }, [shown, key]);
}

/** A language id's name ("typescript" → "TypeScript"), else the id itself. */
function languageName(id: string): string {
  const known = peekMonaco()
    ?.languages.getLanguages()
    .find((language) => language.id === id);
  return known?.aliases?.[0] ?? (id === "plaintext" ? t("code.plainText") : id);
}
