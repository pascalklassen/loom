// A Workspace procedure's refusal, by its code (docs/decisions/workspaces.md):
// screens branch on the reason, never on the server's words.

import { workspaceRefusalData, type WorkspaceRefusal } from "@loom/contract";
import { ORPCError } from "@orpc/client";

/** The refusal's code, when `error` is a Workspace procedure's CONFLICT that has one. */
export function refusalOf(error: unknown): WorkspaceRefusal | undefined {
  if (!(error instanceof ORPCError) || error.code !== "CONFLICT") return undefined;
  const parsed = workspaceRefusalData.safeParse(error.data);
  return parsed.success ? parsed.data.reason : undefined;
}
