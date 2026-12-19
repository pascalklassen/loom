// The server's words for the person mark code as Markdown does, in
// backticks: a branch, a command (docs/STYLEGUIDE.md, Type: `font-mono` is
// for code, paths and branch names). Shown here, the backticks go and what
// they held is set in mono.

import type { ReactNode } from "react";

/** `text` cut into prose and code, the code without its backticks. */
export function codeSpans(text: string): { code: boolean; text: string }[] {
  const parts = text.split("`");
  // An odd count of backticks leaves one unmatched: then none is code.
  if (parts.length % 2 === 0) return [{ code: false, text }];
  return parts
    .map((part, i) => ({ code: i % 2 === 1, text: part }))
    .filter((span) => span.text !== "");
}

/** Code inside a sentence, a branch or a command: in mono, and never broken across lines. */
export function Code({ children }: { children: ReactNode }) {
  return <code className="font-mono whitespace-nowrap">{children}</code>;
}

/** Server text with its `code` set in mono. */
export function CodeSpans({ text }: { text: string }) {
  return codeSpans(text).map((span, i) =>
    span.code ? <Code key={i}>{span.text}</Code> : span.text,
  );
}
