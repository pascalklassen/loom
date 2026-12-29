// "Restore a backup" from any folder: the one with the second copies, on a new
// computer. First the folder, then the backups in it, then the question.

import type { BackupFile } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@loom/ui/components/dialog";
import { useMutation } from "@tanstack/react-query";
import { useState, type ReactElement } from "react";
import { whyFailed } from "../failure.ts";
import { RepositoryFolder } from "../projects/repository-folder.tsx";
import { orpc } from "../rpc/client.ts";
import { BackupList } from "./backup-list.tsx";
import { useBackups } from "./backups-query.ts";
import { RestoreQuestion, useRestore, type Present } from "./restore-question.tsx";

export function RestoreFromFolder({
  present,
  children,
}: {
  present: Present;
  /** The button that opens it. */
  children: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  const restore = useRestore();
  return (
    <Dialog open={open} onOpenChange={(next) => restore.isPending || setOpen(next)}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <Steps present={present} restore={restore} />
      </DialogContent>
    </Dialog>
  );
}

function Steps({ present, restore }: { present: Present; restore: ReturnType<typeof useRestore> }) {
  // The folder Loom knows, as after its database is gone.
  const [folder, setFolder] = useState(useBackups()?.secondCopy?.folder ?? "");
  const [chosen, setChosen] = useState<BackupFile | null>(null);
  const look = useMutation(orpc.backup.look.mutationOptions());
  if (chosen && look.data) {
    return (
      <RestoreQuestion
        backup={chosen}
        folder={look.data.folder}
        present={present}
        restore={restore}
        onCancel={() => {
          restore.reset();
          setChosen(null);
        }}
      />
    );
  }
  return (
    <form
      aria-label="Restore a backup"
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        if (folder.trim() && !look.isPending) look.mutate({ folder });
      }}
    >
      <DialogHeader>
        <DialogTitle className="mr-6">Restore a backup</DialogTitle>
        <DialogDescription>
          In which folder are Loom's backups? The one with the second copies, for example.
        </DialogDescription>
      </DialogHeader>
      <RepositoryFolder
        label="Folder with backups"
        value={folder}
        onChange={(next) => {
          setFolder(next);
          look.reset();
        }}
        problem={look.isError ? whyFailed(look.error) : undefined}
        disabled={look.isPending}
      />
      {look.data ? (
        look.data.backups.length > 0 ? (
          <div className="-mr-4 max-h-80 overflow-y-auto pr-4">
            <BackupList backups={look.data.backups} onRestore={setChosen} />
          </div>
        ) : (
          <p role="status" className="wrap-anywhere">
            There is no backup of Loom in {look.data.folder}.
          </p>
        )
      ) : (
        <DialogFooter>
          <Button type="submit" disabled={!folder.trim() || look.isPending}>
            Look for backups
          </Button>
        </DialogFooter>
      )}
    </form>
  );
}
