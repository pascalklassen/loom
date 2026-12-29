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
} from "@loom/ui/components/dialog";
import { Input } from "@loom/ui/components/input";
import { RadioGroup, RadioGroupItem } from "@loom/ui/components/radio-group";
import { Textarea } from "@loom/ui/components/textarea";
import type { LandingRoute, Workspace } from "@loom/contract";
import { useMutation } from "@tanstack/react-query";
import { GitMerge } from "lucide-react";
import { useState } from "react";
import { whyFailed } from "../failure.ts";
import { useDraftPaths } from "../files/drafts.ts";
import { orpc } from "../rpc/client.ts";
import { UnsavedFiles } from "./lost-files.tsx";
import { useAskedFor } from "./workspace-commands.ts";
import { refusalOf } from "./workspace-refusal.ts";

/** On the Workspace's page; it opens when the bar, a menu or Search asks for it. */
export function LandDialog({ workspace }: { workspace: Workspace }) {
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
  const unsaved = useDraftPaths(workspace.id);
  const base = workspace.worktree ? (
    <span className="font-mono text-code">{workspace.worktree.baseBranch}</span>
  ) : (
    "the base branch"
  );
  const askOverride = !green || needsOverride;
  const show = (next: boolean) => {
    setOpen(next);
    if (next) {
      land.reset();
      setNeedsOverride(false);
      setTitle(workspace.title);
    }
  };
  const giveFocusBack = useAskedFor("landing", workspace.id, () => show(true));

  return (
    <Dialog open={open} onOpenChange={show}>
      <DialogContent onCloseAutoFocus={giveFocusBack}>
        <DialogHeader>
          <DialogTitle>Land on {base}</DialogTitle>
          <DialogDescription>
            The change goes onto {base} as one commit. Then the Workspace closes and its Worktree is
            removed.
          </DialogDescription>
        </DialogHeader>
        {unsaved.length > 0 && (
          <div role="alert" className="text-row wrap-anywhere text-destructive">
            <UnsavedFiles files={unsaved} landing />
          </div>
        )}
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
          <RadioGroup<LandingRoute> aria-label="How to land" value={route} onValueChange={setRoute}>
            <RadioGroupItem
              value="local"
              description={<>Commits to {base} on this machine. Nothing is pushed.</>}
            >
              Merge here
            </RadioGroupItem>
            <RadioGroupItem
              value="pr"
              description="Pushes the branch, opens a PR on GitHub (or uses the open one), and squash-merges it."
            >
              Through a pull request
            </RadioGroupItem>
          </RadioGroup>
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
            {whyFailed(land.error)}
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
            {land.isPending ? (
              "Landing…"
            ) : sourcePr ? (
              `Merge PR #${sourcePr.number}`
            ) : route === "local" ? (
              // One item of the button's row, so the space before the name stays.
              <span>Land on {base}</span>
            ) : (
              "Open and merge the PR"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
