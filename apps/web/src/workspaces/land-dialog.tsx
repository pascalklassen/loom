// Landing a workspace: one squash commit on the base branch, made here or
// through a PR, under a title the person confirms. Without a green check the
// person says why they land anyway.

import { Button } from "@loom/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@loom/ui/components/dialog";
import { Input } from "@loom/ui/components/input";
import { Textarea } from "@loom/ui/components/textarea";
import type { LandingRoute, Workspace } from "@loom/contract";
import { useMutation } from "@tanstack/react-query";
import { GitMerge } from "lucide-react";
import { useEffect, useState } from "react";
import { orpc } from "../rpc/client.ts";
import { useWorkspaceCommands } from "./workspace-commands.ts";
import { refusalOf } from "./workspace-refusal.ts";

export function LandButton({
  workspace,
  disabled,
  describedBy,
}: {
  workspace: Workspace;
  disabled: boolean;
  /** The id of the words that say why Land is withheld. */
  describedBy?: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  // A PR's Workspace lands by merging its PR (docs/adr/0002-new-workspace-from-a-source.md).
  const sourcePr = workspace.source?.kind === "pr" ? workspace.source : null;
  const [route, setRoute] = useState<LandingRoute>(sourcePr ? "pr" : "local");
  const green = workspace.check?.state === "passed";
  const [needsOverride, setNeedsOverride] = useState(false);
  const [override, setOverride] = useState("");
  const [title, setTitle] = useState(workspace.title);
  const land = useMutation({
    ...orpc.workspace.land.mutationOptions(),
    onSuccess: () => setOpen(false),
    onError: (error) => {
      // The server knows whether the check is green for these exact files.
      if (refusalOf(error) === "check-not-green") setNeedsOverride(true);
    },
  });
  const base = workspace.worktree?.baseBranch ?? "the base branch";
  const askOverride = !green || needsOverride;
  const show = (next: boolean) => {
    setOpen(next);
    if (next) {
      land.reset();
      setNeedsOverride(false);
      setTitle(workspace.title);
    }
  };
  // The palette's "Land the workspace…" opens the same dialog.
  const asked = useWorkspaceCommands((state) => state.landing === workspace.id);
  useEffect(() => {
    if (!asked) return;
    useWorkspaceCommands.getState().setLanding(null);
    if (!disabled) show(true);
  });

  return (
    <Dialog open={open} onOpenChange={show}>
      <DialogTrigger asChild>
        <Button size="sm" disabled={disabled} aria-describedby={describedBy}>
          <GitMerge />
          Land
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Land on {base}</DialogTitle>
          <DialogDescription>
            The change goes onto {base} as one commit. Then the workspace closes and its Worktree is
            removed.
          </DialogDescription>
        </DialogHeader>
        <label className="flex flex-col gap-1 text-row">
          Commit title
          <Input
            value={title}
            maxLength={200}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Say what the change does"
          />
        </label>
        {sourcePr ? (
          <p className="text-row">
            Squash-merges PR #{sourcePr.number} on GitHub, with the Workspace's commits pushed to
            it.
          </p>
        ) : (
          <fieldset className="flex flex-col gap-2 text-row">
            <legend className="sr-only">How to land</legend>
            <label className="flex items-start gap-2">
              <input
                type="radio"
                name="route"
                checked={route === "local"}
                onChange={() => setRoute("local")}
                className="mt-1"
              />
              <span>
                Merge here
                <span className="block text-2xs text-muted-foreground">
                  Commits to {base} on this machine. Nothing is pushed.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input
                type="radio"
                name="route"
                checked={route === "pr"}
                onChange={() => setRoute("pr")}
                className="mt-1"
              />
              <span>
                Through a pull request
                <span className="block text-2xs text-muted-foreground">
                  Pushes the branch, opens a PR on GitHub (or uses the open one), and squash-merges
                  it.
                </span>
              </span>
            </label>
          </fieldset>
        )}
        {askOverride && (
          <label className="flex flex-col gap-1 text-row">
            {green ? "The check isn't green for these files." : "There's no passing check."} Why
            land anyway?
            <Textarea
              aria-label="Why land without a green check"
              value={override}
              onChange={(event) => setOverride(event.target.value)}
              placeholder="Say why this is safe to land"
            />
          </label>
        )}
        {land.isError && (
          <p role="alert" className="text-row text-destructive">
            {land.error.message}
          </p>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button
            disabled={land.isPending || !title.trim() || (askOverride && !override.trim())}
            onClick={() =>
              land.mutate({
                workspaceId: workspace.id,
                route,
                title: title.trim(),
                ...(askOverride && override.trim() ? { checkOverride: override.trim() } : {}),
              })
            }
          >
            <GitMerge />
            {land.isPending
              ? "Landing…"
              : route === "local"
                ? `Land on ${base}`
                : "Open and merge the PR"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
