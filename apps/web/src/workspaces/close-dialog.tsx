// Closing a Workspace asks first: its change doesn't land and its Worktree goes,
// and with it whatever isn't committed yet, which the question names.

import { midTurn, type GitStatus, type Session, type Workspace } from "@loom/contract";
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
import { toast } from "@loom/ui/components/sonner";
import { useMutation } from "@tanstack/react-query";
import { Fragment, useState } from "react";
import { useReadableGitStatus } from "../git/git-query.ts";
import { orpc } from "../rpc/client.ts";
import { useAskedFor } from "./workspace-commands.ts";
import { refusalOf } from "./workspace-refusal.ts";

const namesShown = 3;

/** The files that hold uncommitted changes. */
function uncommittedOf(status: GitStatus | undefined): string[] {
  if (!status) return [];
  const files = [...status.staged, ...status.unstaged, ...status.conflicted];
  return [...new Set(files.map(({ path }) => path))];
}

/** What closing would lose, in words, naming the first few files. */
function Loss({ files }: { files: readonly string[] }) {
  if (files.length === 0) return "Changes that aren't committed would be lost.";
  return (
    <>
      {files.length === 1 ? "1 file isn't" : `${files.length} files aren't`} committed, and would be
      lost:{" "}
      {files.slice(0, namesShown).map((path, index) => (
        <Fragment key={path}>
          {index > 0 && ", "}
          <span className="font-mono text-code">{path}</span>
        </Fragment>
      ))}
      {files.length > namesShown && ` and ${files.length - namesShown} more`}.
    </>
  );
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
  const loses = refused || uncommitted.length > 0;
  const close = useMutation({
    ...orpc.workspace.close.mutationOptions(),
    onSuccess: () => setOpen(false),
    onError: (error, input) => {
      if (!input.discard && refusalOf(error) === "uncommitted-changes") return setRefused(true);
      setOpen(false);
      toast.error("Couldn't close the Workspace", { description: error.message });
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
            {workspace.landing ? "Close this Workspace?" : "Close without landing?"}
          </DialogTitle>
          <DialogDescription className="wrap-anywhere">
            {midTurn(session?.state) && "Claude will be stopped. "}
            The Worktree of “{workspace.title}” will be removed. What is committed stays on its
            branch, and its chat stays to read.
          </DialogDescription>
        </DialogHeader>
        {loses && (
          <p role="alert" className="wrap-anywhere text-destructive">
            <Loss files={uncommitted} />
          </p>
        )}
        <DialogFooter>
          <DialogClose asChild>
            {/* First, so the dialog opens on it. */}
            <Button variant="outline">Keep it</Button>
          </DialogClose>
          <Button
            variant="destructive"
            disabled={close.isPending}
            onClick={() =>
              close.mutate({ workspaceId: workspace.id, ...(loses ? { discard: true } : {}) })
            }
          >
            {close.isPending ? "Closing…" : loses ? "Discard and close" : "Close Workspace"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
