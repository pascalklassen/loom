// A Workspace's actions: Land, Close and the Check, on its own page, under its
// header, in the chat's column. What it offers is what the Workspace lifecycle
// allows now: an action that is withheld still shows, disabled, with the reason
// in words beside it. A closed Workspace says how it ended instead.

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
import { workspaceActions, type Session, type Workspace } from "@loom/contract";
import { useMutation } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { ChatColumn } from "../chats/chat-column.tsx";
import { CodeSpans } from "../code/code-spans.tsx";
import { orpc } from "../rpc/client.ts";
import { CheckBar } from "./check-bar.tsx";
import { LandButton } from "./land-dialog.tsx";
import { withheldWords } from "./withheld.ts";
import { useWorkspaceCommands } from "./workspace-commands.ts";
import { refusalOf } from "./workspace-refusal.ts";

/** States whose error belongs to the actions: setup's own show with the setup. */
export const actionErrorStates = new Set<Workspace["state"]>([
  "open",
  "landing",
  "closing",
  "close-failed",
]);

export function WorkspaceActions({
  workspace,
  session,
  checkOutput,
}: {
  workspace: Workspace;
  /** The Session the Workspace shows (`workspaceSession`), once the client knows it. */
  session?: Session | undefined;
  /** The running Check's output so far. */
  checkOutput: string;
}) {
  const can = workspaceActions(workspace, session);
  const ids = useId();
  const ended = workspace.state === "closed" || workspace.state === "failed";
  const landWhy = can.land.allowed ? null : withheldWords("Landing", can.land.reason);
  const closeWhy = can.close.allowed
    ? null
    : workspace.state === "landing"
      ? "Landing closes the Workspace itself."
      : withheldWords("Closing", can.close.reason);

  return (
    <ChatColumn>
      <section aria-label="Workspace actions" className="flex flex-col border-b">
        {workspace.state === "closed" && <ClosedNote workspace={workspace} />}
        {workspace.lastError && actionErrorStates.has(workspace.state) && (
          <p role="alert" className="pt-2 text-row text-destructive">
            <CodeSpans text={workspace.lastError} />
          </p>
        )}
        {!ended && (
          <div className="flex flex-col gap-1.5 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <LandButton
                workspace={workspace}
                disabled={!can.land.allowed}
                describedBy={landWhy ? `${ids}-land` : undefined}
              />
              <CloseWorkspaceButton
                workspace={workspace}
                allowed={can.close.allowed}
                describedBy={closeWhy ? `${ids}-close` : undefined}
              />
            </div>
            {landWhy && (
              <p id={`${ids}-land`} className="text-2xs text-muted-foreground">
                {landWhy}
              </p>
            )}
            {closeWhy && (
              <p id={`${ids}-close`} className="text-2xs text-muted-foreground">
                {closeWhy}
              </p>
            )}
          </div>
        )}
        {(can.runCheck.allowed || can.runCheck.reason === "check-running") && (
          <CheckBar workspace={workspace} output={checkOutput} />
        )}
      </section>
    </ChatColumn>
  );
}

function ClosedNote({ workspace }: { workspace: Workspace }) {
  const branch = workspace.worktree?.branch;
  const landing = workspace.landing;
  return (
    <div role="status" className="flex flex-col gap-1 py-2 text-row text-muted-foreground">
      {landing && (
        <p>
          Landed on {workspace.worktree?.baseBranch} as{" "}
          <span className="font-mono">{landing.commit.slice(0, 10)}</span>
          {landing.prUrl && (
            <>
              {" "}
              through{" "}
              <a
                href={landing.prUrl}
                target="_blank"
                rel="noreferrer"
                className="break-all text-link underline-offset-4 hover:underline"
              >
                {landing.prUrl}
              </a>
            </>
          )}
          .{landing.checkOverride && <> Landed without a green check: “{landing.checkOverride}”</>}
        </p>
      )}
      {landing?.note && <p>{landing.note}</p>}
      <p>
        {workspace.worktree?.branchKept && branch ? (
          <>
            Closed. Its Worktree is removed; the branch <span className="font-mono">{branch}</span>{" "}
            is kept, because its work isn't in {workspace.worktree.baseBranch}.
          </>
        ) : (
          "Closed. Its Worktree and branch are removed."
        )}
      </p>
    </div>
  );
}

/** Close, with a second step when the Worktree holds uncommitted changes. */
function CloseWorkspaceButton({
  workspace,
  allowed,
  describedBy,
}: {
  workspace: Workspace;
  allowed: boolean;
  describedBy?: string | undefined;
}) {
  const [refusal, setRefusal] = useState<string | null>(null);
  const close = useMutation({
    ...orpc.workspace.close.mutationOptions(),
    onSuccess: () => setRefusal(null),
    onError: (error, input) => {
      if (!input.discard && refusalOf(error) === "uncommitted-changes") {
        setRefusal(error.message);
        return;
      }
      toast.error(error instanceof Error ? error.message : "Couldn't close the Workspace");
    },
  });
  // The palette's "Close the workspace" closes it as this button does.
  const asked = useWorkspaceCommands((state) => state.closing === workspace.id);
  useEffect(() => {
    if (!asked) return;
    useWorkspaceCommands.getState().setClosing(null);
    if (allowed && !close.isPending) close.mutate({ workspaceId: workspace.id });
  });
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        disabled={close.isPending || !allowed}
        aria-describedby={describedBy}
        onClick={() => close.mutate({ workspaceId: workspace.id })}
      >
        <X />
        {close.isPending
          ? "Closing…"
          : workspace.state === "close-failed"
            ? "Close again"
            : "Close"}
      </Button>
      <Dialog open={refusal !== null} onOpenChange={(open) => !open && setRefusal(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Discard uncommitted changes?</DialogTitle>
            <DialogDescription>{refusal}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" autoFocus>
                Keep the Workspace
              </Button>
            </DialogClose>
            <Button
              variant="destructive"
              disabled={close.isPending}
              onClick={() => close.mutate({ workspaceId: workspace.id, discard: true })}
            >
              Discard and close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
