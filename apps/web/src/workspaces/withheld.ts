// Why a Workspace action is withheld, in the web app's own words
// (docs/decisions/workspaces.md: clients read the lifecycle's reason and
// choose their own words for it).

import type { WorkspaceRefusal } from "@loom/contract";

const waits: Partial<Record<WorkspaceRefusal, string>> = {
  "in-progress": "while the workspace is busy",
  "not-ready": "until the workspace is open",
  "agent-not-started": "until the agent has started",
  "agent-working": "until the agent's turn ends",
  "another-session-working": "until the other thread's turn ends",
  "check-running": "until the check finishes",
  "no-failed-check": "for a failed check",
  "nothing-staged": "until something is staged",
  "unresolved-conflicts": "until the conflicts are resolved and staged",
};

/** "Landing waits until the agent's turn ends." `doing` names the action as a noun. */
export function withheldWords(doing: string, reason: WorkspaceRefusal): string {
  if (reason === "workspace-ended") return `${doing} is over: the workspace is closed.`;
  const phrase = waits[reason];
  return phrase ? `${doing} waits ${phrase}.` : `${doing} isn't possible now.`;
}
