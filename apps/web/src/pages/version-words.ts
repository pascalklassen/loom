// A Version in words: who made it, when, and why.

import type { PageAuthor, PageVersion, Session } from "@loom/contract";
import { capitalized, dayInWords, timeInWords } from "../day-words.ts";

const authors: Record<PageAuthor["kind"], string> = {
  person: "You",
  session: "Claude",
  loom: "Loom",
};
export const authorInWords = ({ by }: PageVersion): string => authors[by.kind];

/** "Mon, 14 Dec, 09:05, by you" */
export function versionInWords(version: PageVersion, now: number): string {
  const who = version.by.kind === "person" ? "you" : authorInWords(version);
  return `${capitalized(dayInWords(version.at, now))}, ${timeInWords(version.at)}, by ${who}`;
}

/** What it says under who made it: what they did, or the chat it was made in. */
export function reasonInWords(
  { by, reason }: PageVersion,
  sessions: readonly Session[] | undefined,
  now: number,
): string | undefined {
  if (reason?.type === "restored") {
    return `Restored ${dayInWords(reason.at, now)}, ${timeInWords(reason.at)}`;
  }
  if (reason) return reason.what;
  if (by.kind !== "session") return undefined;
  return sessions?.find(({ id }) => id === by.sessionId)?.title;
}
