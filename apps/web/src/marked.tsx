// A line of text with what a search found in it marked.

import type { Mark } from "@loom/contract";
import type { ReactNode } from "react";

export function Marked({ text, marks }: { text: string; marks: readonly Mark[] }): ReactNode {
  let at = 0;
  const parts = marks.flatMap(({ start, end }) => {
    const before = text.slice(at, start);
    at = end;
    return [
      before,
      <mark key={start} className="rounded-sm bg-chosen text-strong">
        {text.slice(start, end)}
      </mark>,
    ];
  });
  return [...parts, text.slice(at)];
}
