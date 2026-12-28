// The backups to go back to, a row each: when it was made, how large it is and
// where it lies, with "Restore". Settings lists Loom's own, "Restore a backup"
// those in any folder.

import type { BackupFile, KeptBackup } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { useState } from "react";
import { useNow } from "../workspaces/workspace-age.ts";
import { backupTitle, sizeWords } from "./backup-words.ts";

const shownAtFirst = 7;

export function BackupList({
  backups,
  whereOf,
  onRestore,
}: {
  backups: readonly (BackupFile & Partial<Pick<KeptBackup, "places">>)[];
  /** Where one lies, when that is worth a word. */
  whereOf?: (places: KeptBackup["places"]) => string | null;
  onRestore: (backup: BackupFile) => void;
}) {
  const now = useNow();
  const [all, setAll] = useState(false);
  const shown = all ? backups : backups.slice(0, shownAtFirst);
  return (
    <div className="flex flex-col gap-1">
      <ul aria-label="Backups" className="flex flex-col">
        {shown.map((backup) => {
          const title = backupTitle(backup.madeAt, now);
          const where = backup.places && whereOf?.(backup.places);
          return (
            <li
              key={backup.name}
              className="flex min-h-list-row items-center gap-3 border-b py-1 text-row last:border-b-0"
            >
              <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3">
                <time dateTime={new Date(backup.madeAt).toISOString()} className="text-strong">
                  {title}
                </time>
                <span className="text-2xs text-muted-foreground">
                  {[sizeWords(backup.size), where].filter(Boolean).join(", ")}
                </span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Restore the backup: ${title}`}
                onClick={() => onRestore(backup)}
              >
                Restore
              </Button>
            </li>
          );
        })}
      </ul>
      {shown.length < backups.length && (
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2.5 self-start touch:-ml-3.5"
          onClick={() => setAll(true)}
        >
          Show {backups.length - shown.length} more
        </Button>
      )}
    </div>
  );
}
