// The question before a restore, in a dialog: what it takes away, and what it
// leaves. The dialog stays until the server has the backup ready and the present
// backed up; a refusal shows in it, and nothing has changed then. From there on
// the whole page says what happens (restore-gate.tsx).

import type { BackupFile } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@loom/ui/components/dialog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { useRef, useState } from "react";
import { whyFailed } from "../failure.ts";
import { orpc } from "../rpc/client.ts";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import { useNow } from "../workspaces/workspace-age.ts";
import { backupDay } from "./backup-words.ts";
import { backupsQuery, useBackups } from "./backups-query.ts";

/** What Loom holds now, which the restore replaces. */
export type Present = "something" | "nothing" | "no-database";

const whatHappens: Record<Present, string> = {
  something:
    "Everything since then goes: Projects, Pages, chats, Workspaces and settings. Loom backs up the present first, stops Claude, and starts again. Folders and branches stay as they are.",
  nothing:
    "Projects, Pages, chats, Workspaces and settings are then as they were that day. A Workspace whose Worktree isn't on this computer shows as closed.",
  "no-database":
    "Everything since then is lost. Folders and branches stay as they are, and so does the damaged file, if there is one.",
};

export function useRestore() {
  const queryClient = useQueryClient();
  return useMutation({
    ...orpc.backup.restore.mutationOptions(),
    onSuccess: (status) => queryClient.setQueryData(backupsQuery.queryKey, status),
  });
}

/** What Loom does until it stops, for a wait long enough to notice. */
export function RestoreProgress({ pending }: { pending: boolean }) {
  const making = useBackups()?.doing === "making";
  if (!useAfter(pending, spinnerAfterMs)) return null;
  return (
    <p role="status" className="flex items-center gap-2 text-row text-muted-foreground">
      <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin" />
      {making ? "Backing up the present…" : "Checking the backup…"}
    </p>
  );
}

/** The question itself, in a dialog that is open. */
export function RestoreQuestion({
  backup,
  folder,
  present,
  restore,
  onCancel,
}: {
  backup: BackupFile;
  /** The folder it is in; without one it is Loom's own. */
  folder?: string | undefined;
  present: Present;
  restore: ReturnType<typeof useRestore>;
  onCancel: () => void;
}) {
  const now = useNow();
  return (
    <>
      <DialogHeader>
        <DialogTitle className="mr-6">
          Take all of Loom back to {backupDay(backup.madeAt, now)}?
        </DialogTitle>
        <DialogDescription>{whatHappens[present]}</DialogDescription>
      </DialogHeader>
      <RestoreProgress pending={restore.isPending} />
      {restore.isError && (
        <p role="alert" className="wrap-anywhere text-destructive">
          {whyFailed(restore.error)}
        </p>
      )}
      <DialogFooter>
        {/* First, so the dialog opens on it. */}
        <Button variant="outline" disabled={restore.isPending} onClick={onCancel}>
          Cancel
        </Button>
        <Button
          disabled={restore.isPending}
          onClick={() => restore.mutate({ name: backup.name, ...(folder ? { folder } : {}) })}
        >
          Restore
        </Button>
      </DialogFooter>
    </>
  );
}

/** Asks about one of Loom's own backups; closed while `backup` is null. */
export function RestoreDialog({
  backup,
  onClose,
}: {
  backup: BackupFile | null;
  onClose: () => void;
}) {
  const restore = useRestore();
  const row = useRef<Element | null>(null);
  // It keeps its words while it fades out.
  const [last, setLast] = useState(backup);
  if (backup && backup !== last) setLast(backup);
  const close = () => {
    if (restore.isPending) return;
    restore.reset();
    onClose();
  };
  return (
    <Dialog open={backup !== null} onOpenChange={(open) => open || close()}>
      <DialogContent
        onOpenAutoFocus={() => (row.current = document.activeElement)}
        onCloseAutoFocus={() => (row.current as HTMLElement | null)?.focus()}
      >
        {last && (
          <RestoreQuestion backup={last} present="something" restore={restore} onCancel={close} />
        )}
      </DialogContent>
    </Dialog>
  );
}
