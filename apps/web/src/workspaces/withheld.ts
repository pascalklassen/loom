// Why a Workspace action is withheld, in the web app's own words
// (clients read the lifecycle's reason and choose their own words for it).

import type { WorkspaceRefusal } from "@loom/contract";
import { t } from "@loom/language";

const waits = {
  "in-progress": "withheld.inProgress",
  "not-ready": "withheld.notReady",
  "agent-not-started": "withheld.agentNotStarted",
  "agent-working": "withheld.agentWorking",
  "another-session-working": "withheld.anotherSessionWorking",
  "check-running": "withheld.checkRunning",
  "no-failed-check": "withheld.noFailedCheck",
  "nothing-staged": "withheld.nothingStaged",
  "unresolved-conflicts": "withheld.unresolvedConflicts",
  "workspace-ended": "withheld.ended",
} as const satisfies Partial<Record<WorkspaceRefusal, string>>;

type Doing =
  | "sending"
  | "staging"
  | "committing"
  | "landing"
  | "closing"
  | "newChat"
  | "runningCheck"
  | "stoppingCheck"
  | "sendingCheck"
  | "runningSetup"
  | "runningSetupAgain"
  | "startingAnyway";

/** "Landing waits until Claude is done." */
export function withheldWords(doing: Doing, reason: WorkspaceRefusal): string {
  const text = reason in waits ? waits[reason as keyof typeof waits] : "withheld.notNow";
  return t(text, { doing: t(`withheld.doing.${doing}`) });
}
