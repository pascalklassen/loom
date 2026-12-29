// A Version in words: who made it, when, and why.

import type { PageAuthor, PageVersion, Session } from "@loom/contract";
import { capitalized, dayInWords, timeInWords } from "../day-words.ts";

const authors: Record<PageAuthor["kind"], string> = {
  person: "You",
  session: "Claude",
  loom: "Loom",
};
export const authorInWords = (version: PageVersion): string =>
  together(version) ? "Claude and you" : authors[version.by.kind];

/** Whether the person typed too, while Claude's turn went on. */
const together = ({ reason }: PageVersion): boolean => reason?.type === "together";

/** "Mon, 14 Dec, 09:05, by you" */
export function versionInWords(version: PageVersion, now: number): string {
  const who = version.by.kind === "person" ? "you" : authorInWords(version);
  return `${capitalized(dayInWords(version.at, now))}, ${timeInWords(version.at)}, by ${who}`;
}

/** What it says under who made it: what they did. */
export function reasonInWords({ reason }: PageVersion, now: number): string | undefined {
  if (reason?.type === "restored") {
    return `Restored ${dayInWords(reason.at, now)}, ${timeInWords(reason.at)}`;
  }
  return reason?.type === "did" ? reason.what : undefined;
}

/** The chat it was made in, if that is still there. */
export const chatOf = (
  { by }: PageVersion,
  sessions: readonly Session[] | undefined,
): Session | undefined =>
  by.kind === "session" ? sessions?.find(({ id }) => id === by.sessionId) : undefined;
