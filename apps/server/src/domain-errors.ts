// How the server's own errors reach a client: each module refuses with an error
// of its own, and this one table turns it into the wire's error, for /rpc and
// for the plain HTTP routes alike. A refusal a client acts on carries its code.

import { ORPCError } from "@orpc/server";
import { AttachmentError } from "./attachments/attachments.ts";
import { BackupError } from "./backups/backup-error.ts";
import { ReadOnlyDatabaseError } from "./db/database.ts";
import { DeviceError } from "./devices/devices.ts";
import { ExportError } from "./export/exports.ts";
import { PageError } from "./pages/page-error.ts";
import { ProjectError } from "./projects/projects.ts";
import { SessionError } from "./sessions/sessions.ts";
import { TrashError } from "./trash/trash.ts";
import { TurnUndoError } from "./undo/turn-undo.ts";
import { WorkspaceError } from "./workspaces/workspace-error.ts";

const codes = {
  invalid: "BAD_REQUEST",
  "not-found": "NOT_FOUND",
  conflict: "CONFLICT",
} as const;

/** The wire's error for one of the server's own, or undefined for anything else. */
export function wireError(error: unknown): ORPCError<string, unknown> | undefined {
  if (
    error instanceof ProjectError ||
    error instanceof DeviceError ||
    error instanceof PageError ||
    error instanceof AttachmentError ||
    error instanceof TrashError ||
    error instanceof TurnUndoError ||
    error instanceof BackupError ||
    error instanceof ExportError
  ) {
    return new ORPCError(codes[error.reason], { message: error.message });
  }
  if (error instanceof SessionError || error instanceof WorkspaceError) {
    return new ORPCError(codes[error.reason], {
      message: error.message,
      ...(error.refusal ? { data: { reason: error.refusal } } : {}),
    });
  }
  if (error instanceof ReadOnlyDatabaseError) {
    return new ORPCError("PRECONDITION_FAILED", { message: error.message });
  }
  return undefined;
}
