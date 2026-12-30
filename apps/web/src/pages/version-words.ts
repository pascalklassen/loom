// A Version in words: who made it, when, and why.

import type { PageVersion, Session, Workspace } from "@loom/contract";
import { t } from "@loom/language";
import { dayInWords, timeInWords } from "../day-words.ts";
import { capitalized } from "../words.ts";

export function authorInWords(version: PageVersion): string {
  if (together(version)) return t("pages.history.claudeAndYou");
  const { kind } = version.by;
  return kind === "person" ? t("pages.history.you") : kind === "session" ? "Claude" : "Loom";
}

/** Whether the person typed too, while Claude's turn went on. */
const together = ({ reason }: PageVersion): boolean => reason?.type === "together";

/** "today, 09:05" */
export const momentInWords = (at: number, now: number): string =>
  t("pages.history.when", { day: dayInWords(at, now), time: timeInWords(at) });

/** "Mon, 14 Dec, 09:05, by you" */
export function versionInWords(version: PageVersion, now: number): string {
  const author = together(version)
    ? t("pages.history.byClaudeAndYou")
    : version.by.kind === "person"
      ? t("pages.history.byYou")
      : authorInWords(version);
  return t("pages.history.by", { when: capitalized(momentInWords(version.at, now)), author });
}

/** What it says under who made it: what they did. */
export function reasonInWords({ reason }: PageVersion, now: number): string | undefined {
  if (reason?.type === "restored") {
    return t("pages.history.restoredWhen", { when: momentInWords(reason.at, now) });
  }
  if (reason?.type === "undid") {
    return reason.again ? t("pages.history.didAgain") : t("pages.history.undid");
  }
  return reason?.type === "did" ? reason.what : undefined;
}

/** How many lines of what it did a list has room for. */
const didAtMost = 3;

/** What it changed in how a Database is set up, the first of it when that is a lot. */
export function didInWords({ did = [] }: PageVersion): string[] {
  if (did.length <= didAtMost) return did;
  const more = did.length - didAtMost + 1;
  return [...did.slice(0, didAtMost - 1), t("pages.history.andMore", { number: more })];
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
