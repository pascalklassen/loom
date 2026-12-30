// Closing a Workspace asks first: its change doesn't land and its Worktree goes,
// and with it whatever isn't committed yet or isn't even saved, which the question names.

import { midTurn, type GitStatus, type Session, type Workspace } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@loom/ui/components/dialog";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { sayWithReason } from "../failure.ts";
import { useDraftPaths } from "../files/drafts.ts";
import { useReadableGitStatus } from "../git/git-query.ts";
import { orpc } from "../rpc/client.ts";
import { UncommittedFiles, UnsavedFiles } from "./lost-files.tsx";
import { useAskedFor } from "./workspace-commands.ts";
import { refusalOf } from "./workspace-refusal.ts";

/** The files that hold uncommitted changes. */
function uncommittedOf(status: GitStatus | undefined): string[] {
  if (!status) return [];
  const files = [...status.staged, ...status.unstaged, ...status.conflicted];
  return [...new Set(files.map(({ path }) => path))];
}

/** On the Workspace's page; it opens when a button, a menu or Search asks for it. */
export function CloseDialog({
  workspace,
  session,
}: {
  workspace: Workspace;
  session?: Session | undefined;
}) {
  const [open, setOpen] = useState(false);
  // The server found uncommitted changes this page doesn't know of.
  const [refused, setRefused] = useState(false);
  const uncommitted = uncommittedOf(useReadableGitStatus(workspace.id).data);
  const discards = refused || uncommitted.length > 0;
  const unsaved = useDraftPaths(workspace.id);
  const loses = discards || unsaved.length > 0;
  const close = useMutation({
    ...orpc.workspace.close.mutationOptions(),
    onSuccess: () => setOpen(false),
    onError: (error, input) => {
      if (!input.discard && refusalOf(error) === "uncommitted-changes") return setRefused(true);
      setOpen(false);
      sayWithReason(t("workspaces.close.failed"), error);
    },
  });
  const giveFocusBack = useAskedFor("closing", workspace.id, () => {
    setRefused(false);
    setOpen(true);
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent onCloseAutoFocus={giveFocusBack}>
        <DialogHeader>
          <DialogTitle>
            {t(workspace.landing ? "workspaces.close.ask" : "workspaces.close.askWithoutLanding")}
          </DialogTitle>
          <DialogDescription className="wrap-anywhere">
            {midTurn(session?.state) && `${t("workspaces.close.claudeStops")} `}
            {t("workspaces.close.worktreeGoes", { title: workspace.title })}
            {workspace.putsTaskBack && ` ${t("workspaces.close.taskGoesBack")}`}
          </DialogDescription>
        </DialogHeader>
        {loses && (
          <div role="alert" className="flex flex-col gap-2 wrap-anywhere text-destructive">
            {discards && <UncommittedFiles files={uncommitted} />}
            {unsaved.length > 0 && <UnsavedFiles files={unsaved} />}
          </div>
        )}
        <DialogFooter>
          <DialogClose asChild>
            {/* First, so the dialog opens on it. */}
            <Button variant="outline">{t("workspaces.close.keep")}</Button>
          </DialogClose>
          <Button
            variant="destructive"
            disabled={close.isPending}
            onClick={() =>
              close.mutate({ workspaceId: workspace.id, ...(discards ? { discard: true } : {}) })
            }
          >
            {t(
              close.isPending
                ? "workspaces.close.closing"
                : loses
                  ? "workspaces.close.discard"
                  : "workspaces.close.close",
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
