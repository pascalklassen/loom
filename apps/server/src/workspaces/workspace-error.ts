// What the server refuses about a Workspace or a checkout, with a message fit
// to show the person, and, for a refusal a client acts on, its code. Kept apart
// from workspaces.ts so the checkout path helpers, which Workspaces itself
// uses, can throw it.

import type { WorkspaceRefusal } from "@loom/contract";
import { SpokenError } from "../settings/spoken-error.ts";

export class WorkspaceError extends SpokenError {
  readonly reason: "invalid" | "not-found" | "conflict";
  readonly refusal: WorkspaceRefusal | undefined;

  constructor(reason: WorkspaceError["reason"], say: () => string, refusal?: WorkspaceRefusal) {
    super(say);
    this.name = "WorkspaceError";
    this.reason = reason;
    this.refusal = refusal;
  }
}

/** Refuses with a CONFLICT that carries its code. */
export function refused(refusal: WorkspaceRefusal, say: () => string): WorkspaceError {
  return new WorkspaceError("conflict", say, refusal);
}
