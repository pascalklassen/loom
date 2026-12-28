// The server's words for the person mark code as Markdown does, in
// backticks: a branch, a command (docs/STYLEGUIDE.md, Type: `font-mono` is
// for code, paths and branch names). Shown here, the backticks go and what
// they held is set in mono. A web address among the words is a link.

import type { ReactNode } from "react";

interface Span {
  kind: "prose" | "code" | "link";
  text: string;
}

/** A web address, without the brackets around it or the punctuation after it. */
const address = /(https?:\/\/[^\s()]*[^\s().,;:!?])/;

const withLinks = (prose: string): Span[] =>
  prose.split(address).map((text, i) => ({ kind: i % 2 === 1 ? "link" : "prose", text }));

/** `text` cut into prose, web addresses and code, the code without its backticks. */
export function codeSpans(text: string): Span[] {
  const parts = text.split("`");
  // An odd count of backticks leaves one unmatched: then none is code.
  const spans =
    parts.length % 2 === 0
      ? withLinks(text)
      : parts.flatMap((part, i): Span[] =>
          i % 2 === 1 ? [{ kind: "code", text: part }] : withLinks(part),
        );
  return spans.filter((span) => span.text !== "");
}

/** Code inside a sentence, a branch or a command: in mono, and never broken across lines. */
export function Code({ children }: { children: ReactNode }) {
  return <code className="font-mono whitespace-nowrap">{children}</code>;
}

/** Server text with its `code` set in mono and its web addresses as links. */
export function CodeSpans({ text }: { text: string }) {
  return codeSpans(text).map((span, i) => {
    if (span.kind === "code") return <Code key={i}>{span.text}</Code>;
    if (span.kind === "prose") return span.text;
    return (
      <a
        key={i}
        href={span.text}
        target="_blank"
        rel="noreferrer"
        className="text-link underline underline-offset-4"
      >
        {span.text}
      </a>
    );
  });
}
