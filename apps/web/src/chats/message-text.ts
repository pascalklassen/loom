// What a Transcript's row says, without drawing it: most of a long chat isn't on the
// page. Find and Search both cover the messages, the person's and Claude's. Find in a
// chat (`wordsOfRow`) covers what else Claude says as it is drawn: its thinking,
// questions and plans. Search (`indexedText`) knows only what the server indexes, the
// messages alone. Neither covers the other tool calls and what they printed.

import { foldText, plainText, type AnsweringClient, type FoldedText } from "@loom/contract";
import { isValidElement, type ReactNode } from "react";
import markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { inlineTags } from "../find/drawn-text.ts";
import { outsideAddress, wordsForPicture } from "../outside-address.ts";
import type { TranscriptRow } from "./transcript.ts";

/** A row is replaced when it changes, so its words are worked out once. */
const known = new WeakMap<TranscriptRow, FoldedText>();

/** The row's words as they are drawn, or null for one that has none of the person's or Claude's. */
export function wordsOfRow(row: TranscriptRow): FoldedText | null {
  const before = known.get(row);
  if (before) return before;
  const text = textOf(row);
  if (text === null) return null;
  const words = foldText(text);
  known.set(row, words);
  return words;
}

/**
 * The row's words as the server's index has them (apps/server/src/search/search-index.ts),
 * so that a window finds the passage Search showed; empty for one it doesn't index.
 */
export function indexedText(row: TranscriptRow): string {
  if (row.kind === "user") return row.text;
  return row.kind === "text" && !row.thinking ? plainText(row.text) : "";
}

function textOf(row: TranscriptRow): string | null {
  switch (row.kind) {
    case "user":
      return row.text;
    case "text":
      return row.thinking ? row.text : markdownText(row.text);
    case "tool":
      // While the plan waits for an answer, its card shows it.
      return row.asks ? null : planText(row.input);
    case "waiting": {
      const open = !row.answered && !row.withdrawn;
      if (row.point.kind === "approval") return open ? planText(row.point.input) : null;
      // The choices go once one is made.
      const asked = row.point.questions.flatMap(({ question, options }) => [
        question,
        ...(open ? options.map(({ label }) => label) : []),
      ]);
      const said = row.answered && `${answersOf(row)} ${answeredWhere(row.answered.by)}`;
      return [...asked, ...(said ? [said] : [])].join("\n");
    }
    default:
      return null;
  }
}

const planText = ({ plan }: { plan?: unknown }): string | null =>
  typeof plan === "string" && plan ? markdownText(plan) : null;

const where = { desktop: "on the desktop", browser: "in a browser" } as const;

/** Where an answer was given, as the card says it after the answer. */
export const answeredWhere = (by: AnsweringClient): string => `Answered ${where[by]}.`;

/** What the person answered to a question, or nothing. */
export function answersOf({ answered }: Extract<TranscriptRow, { kind: "waiting" }>): string {
  const answer = answered?.answer;
  return answer?.kind === "answers" ? `${Object.values(answer.answers).join("; ")}.` : "";
}

/** Markdown as it reads once `Markdown` (code/markdown.tsx) has drawn it, a line for each block. */
export function markdownText(text: string): string {
  return textIn(markdown({ children: text, remarkPlugins: [remarkGfm] })).trim();
}

function textIn(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textIn).join("");
  if (!isValidElement<{ children?: ReactNode; src?: string; alt?: string }>(node)) return "";
  if (node.type === "img") {
    return outsideAddress(node.props.src) === null ? "" : wordsForPicture(node.props.alt);
  }
  const inside = textIn(node.props.children);
  const inline = typeof node.type === "string" && inlineTags.has(node.type);
  return inline ? inside : `\n${inside}\n`;
}
