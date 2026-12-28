// A line somebody asked to see in a file that is opening, or open already: the
// file's editor brings it to its middle and marks it, until the person clicks
// or types there.

import type { editor } from "monaco-editor";
import { useEffect, useRef } from "react";
import { create } from "zustand";

interface LineToShow {
  /** The editor's model path (`fileModelPath`). */
  path: string;
  line: number;
}

const useLineToShow = create<{ asked: LineToShow | null }>()(() => ({ asked: null }));

/** Asks the editor of the file at `path` for `line`: at once, or when it has opened. */
export function showLine(path: string, line: number): void {
  useLineToShow.setState({ asked: { path, line } });
}

export function useLineShown(shown: editor.IStandaloneCodeEditor | null, path: string): void {
  const asked = useLineToShow((state) => (state.asked?.path === path ? state.asked : null));
  const unmark = useRef<(() => void) | null>(null);
  useEffect(() => {
    const model = shown?.getModel();
    if (!shown || !model || !asked) return;
    useLineToShow.setState({ asked: null });
    const line = Math.min(asked.line, model.getLineCount());
    shown.setPosition({ lineNumber: line, column: 1 });
    // An editor that just came into view doesn't know its height yet.
    shown.layout();
    shown.revealLineInCenter(line);
    unmark.current?.();
    const mark = shown.createDecorationsCollection([
      {
        range: { startLineNumber: line, startColumn: 1, endLineNumber: line, endColumn: 1 },
        options: { isWholeLine: true, className: "bg-chosen" },
      },
    ]);
    const clear = () => {
      mark.clear();
      listeners.forEach((listener) => listener.dispose());
      unmark.current = null;
    };
    const listeners = [shown.onMouseDown(clear), shown.onKeyDown(clear)];
    unmark.current = clear;
  }, [shown, asked]);
}
