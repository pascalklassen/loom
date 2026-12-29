// Lines somebody asked to see in a file that is opening, or open already: the
// file's editor brings them to its middle and marks them, until the person clicks
// or types there.

import type { editor } from "monaco-editor";
import { useEffect, useRef } from "react";
import { create } from "zustand";

interface LineToShow {
  /** The editor's model path (`fileModelPath`). */
  path: string;
  from: number;
  to: number;
}

const useLineToShow = create<{ asked: LineToShow | null }>()(() => ({ asked: null }));

/** Asks the editor of the file at `path` for a line, or for several: at once, or when it has opened. */
export function showLine(path: string, from: number, to = from): void {
  useLineToShow.setState({ asked: { path, from, to } });
}

export function useLineShown(shown: editor.IStandaloneCodeEditor | null, path: string): void {
  const asked = useLineToShow((state) => (state.asked?.path === path ? state.asked : null));
  const unmark = useRef<(() => void) | null>(null);
  useEffect(() => {
    const model = shown?.getModel();
    if (!shown || !model || !asked) return;
    useLineToShow.setState({ asked: null });
    const [from, to] = [asked.from, asked.to].map((line) =>
      Math.min(line, model.getLineCount()),
    ) as [number, number];
    shown.setPosition({ lineNumber: from, column: 1 });
    // An editor that just came into view doesn't know its height yet.
    shown.layout();
    shown.revealLinesInCenter(from, to);
    unmark.current?.();
    const mark = shown.createDecorationsCollection([
      {
        range: { startLineNumber: from, startColumn: 1, endLineNumber: to, endColumn: 1 },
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
