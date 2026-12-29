// A Version in words: who made it, when, and why.

import type { PageAuthor, PageVersion, Session, Workspace } from "@loom/contract";
import { dayInWords, timeInWords } from "../day-words.ts";
import { capitalized } from "../words.ts";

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
  if (reason?.type === "undid") {
    return reason.again ? "Did Claude's changes again" : "Undid Claude's changes";
  }
  return reason?.type === "did" ? reason.what : undefined;
}

/** How many lines of what it did a list has room for. */
const didAtMost = 3;

/** What it changed in how a Database is set up, the first of it when that is a lot. */
export function didInWords({ did = [] }: PageVersion): string[] {
  if (did.length <= didAtMost) return did;
  const more = did.length - didAtMost + 1;
  return [...did.slice(0, didAtMost - 1), `and ${more} more changes`];
}

/** The chat it was made in, or whose changes it undid, if that is still there. */
export function chatOf(
  { by, reason }: PageVersion,
  sessions: readonly Session[] | undefined,
): Session | undefined {
  const from = by.kind === "session" ? by : reason?.type === "undid" ? reason : undefined;
  return from && sessions?.find(({ id }) => id === from.sessionId);
}

/** The Workspace Loom made it for, if that is still there. */
export const workspaceOf = (
  { reason }: PageVersion,
  workspaces: readonly Workspace[] | undefined,
): Workspace | undefined =>
  reason?.type === "did" ? workspaces?.find(({ id }) => id === reason.workspaceId) : undefined;
