// What the status bar says about an open file's editor (Relay; plan step
// 8.2's status bar): the cursor's line and column, the indentation, the
// encoding and the language. The cursor moves with every key, so this is a
// keyed store read through useSyncExternalStore (docs/decisions/
// frontend-state.md, "Hot data"): a write to one editor's key wakes only that
// key's readers. The key is the editor's model path.

import type { editor } from "monaco-editor";
import { useEffect, useSyncExternalStore } from "react";
import { peekMonaco } from "./monaco.ts";

export interface EditorStatus {
  /** 1-based, as editors count. */
  line: number;
  column: number;
  /** How many characters are selected; 0 for none. */
  selected: number;
  /** "Spaces: 2" or "Tab size: 4". */
  indentation: string;
  /** Loom reads and saves every file as UTF-8. */
  encoding: "UTF-8";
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
        indentation: options.insertSpaces
          ? `Spaces: ${options.indentSize}`
          : `Tab size: ${options.tabSize}`,
        encoding: "UTF-8",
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
  return known?.aliases?.[0] ?? (id === "plaintext" ? "Plain text" : id);
}
