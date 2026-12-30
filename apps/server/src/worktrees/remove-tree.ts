// Deletes a Worktree's folder. On Windows, antivirus, indexers and processes
// that are just ending hold files for a moment, so a failed delete is tried
// again as a whole pass after 250, 500, 1,000 and 2,000 ms. Node's own
// `maxRetries` retries each entry and keeps going past the rest. A delete that
// still fails names the file in its way.

import { rm } from "node:fs/promises";
import { t } from "@loom/language";
import { SpokenError } from "../settings/spoken-error.ts";

const transient = new Set(["EBUSY", "EPERM", "ENOTEMPTY", "EACCES"]);
export const removeRetryDelaysMs = [250, 500, 1000, 2000];

export class TreeRemovalError extends SpokenError {
  /** The file that couldn't be deleted, when the OS said. */
  readonly blockedPath: string | undefined;

  constructor(folder: string, cause: NodeJS.ErrnoException) {
    const blocked = cause.path && cause.path !== folder ? cause.path : undefined;
    super(
      () =>
        blocked
          ? t("refused.worktrees.fileOpen", { path: blocked })
          : t("refused.worktrees.cantDelete", { path: folder, why: cause.message }),
      { cause },
    );
    this.name = "TreeRemovalError";
    this.blockedPath = blocked;
  }
}

export async function removeTree(
  folder: string,
  delaysMs: readonly number[] = removeRetryDelaysMs,
): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rm(folder, { recursive: true, force: true });
      return;
    } catch (error) {
      const failure = error as NodeJS.ErrnoException;
      const delay = delaysMs[attempt];
      if (delay === undefined || !transient.has(failure.code ?? "")) {
        throw new TreeRemovalError(folder, failure);
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}
