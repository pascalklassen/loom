// How the server's own errors reach a client: each module refuses with an error
// of its own, and this one table turns it into the wire's error, for /rpc and
// for the plain HTTP routes alike. A refusal a client acts on carries its code.

import { ORPCError } from "@orpc/server";
import { AttachmentError } from "./attachments/attachments.ts";
import { BackupError } from "./backups/backup-error.ts";
import { ReadOnlyDatabaseError } from "./db/database.ts";
import { DeviceError } from "./devices/devices.ts";
import { ExportError } from "./export/exports.ts";
import { PageImportError } from "./loom-file/page-imports.ts";
import { PageError } from "./pages/page-error.ts";
import { ProjectError } from "./projects/projects.ts";
import { SessionError } from "./sessions/sessions.ts";
import { TrashError } from "./trash/trash.ts";
import { TurnUndoError } from "./undo/turn-undo.ts";
import { WorkspaceError } from "./workspaces/workspace-error.ts";
import type { Reader } from "./databases/database-table.ts";
import { forThePerson } from "./settings/for-the-person.ts";
import type { SpokenError } from "./settings/spoken-error.ts";

const codes = {
  invalid: "BAD_REQUEST",
  "not-found": "NOT_FOUND",
  conflict: "CONFLICT",
} as const;

/**
 * The wire's error for one of the server's own, in the person's language, or undefined for
 * anything else.
 */
export function wireError(error: unknown, db: Reader): ORPCError<string, unknown> | undefined {
  const about = isRefusal(error)
    ? { code: codes[error.reason], refusal: "refusal" in error ? error.refusal : undefined }
    : error instanceof ReadOnlyDatabaseError
      ? { code: "PRECONDITION_FAILED" as const, refusal: undefined }
      : undefined;
  if (!about) return undefined;
  return new ORPCError(about.code, {
    message: forThePerson(db, (error as SpokenError).say),
    ...(about.refusal ? { data: { reason: about.refusal } } : {}),
  });
}

const refusals = [
  ProjectError,
  DeviceError,
  PageError,
  PageImportError,
  AttachmentError,
  TrashError,
  TurnUndoError,
  BackupError,
  ExportError,
  SessionError,
  WorkspaceError,
] as const;

const isRefusal = (error: unknown): error is InstanceType<(typeof refusals)[number]> =>
  refusals.some((each) => error instanceof each);
