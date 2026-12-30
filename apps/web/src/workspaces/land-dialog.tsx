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
import { t } from "@loom/language";
import { useMutation } from "@tanstack/react-query";
import { GitMerge } from "lucide-react";
import { useState } from "react";
import { whyFailed } from "../failure.ts";
import { useDraftPaths } from "../files/drafts.ts";
import { Filled, slot } from "../filled.tsx";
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
    t("workspaces.baseBranch")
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
          <DialogTitle>
            <Filled text={t("workspaces.land.on", { base: slot })}>{base}</Filled>
          </DialogTitle>
          <DialogDescription>
            <Filled text={t("workspaces.land.about", { base: slot })}>{base}</Filled>
          </DialogDescription>
        </DialogHeader>
        {unsaved.length > 0 && (
          <div role="alert" className="text-row wrap-anywhere text-destructive">
            <UnsavedFiles files={unsaved} landing />
          </div>
        )}
        <label className="flex flex-col gap-1 text-row">
          {t("workspaces.land.title")}
          <Input
            value={title}
            maxLength={200}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={t("workspaces.land.titleExample")}
          />
        </label>
        {sourcePr ? (
          <p className="text-row">
            {t("workspaces.land.mergesPr", { number: String(sourcePr.number) })}
          </p>
        ) : (
          <RadioGroup<LandingRoute>
            aria-label={t("workspaces.land.how")}
            value={route}
            onValueChange={setRoute}
          >
            <RadioGroupItem
              value="local"
              description={
                <Filled text={t("workspaces.land.hereAbout", { base: slot })}>{base}</Filled>
              }
            >
              {t("workspaces.land.here")}
            </RadioGroupItem>
            <RadioGroupItem value="pr" description={t("workspaces.land.prAbout")}>
              {t("workspaces.land.pr")}
            </RadioGroupItem>
          </RadioGroup>
        )}
        {askOverride && (
          <label className="flex flex-col gap-1 text-row">
            {t(green ? "workspaces.land.notGreen" : "workspaces.land.noCheck")}
            <Textarea
              aria-label={t("workspaces.land.whyLabel")}
              value={override}
              onChange={(event) => setOverride(event.target.value)}
              placeholder={t("workspaces.land.whyExample")}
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
            <Button variant="outline">{t("common.cancel")}</Button>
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
              t("workspaces.land.landing")
            ) : sourcePr ? (
              t("workspaces.land.mergePr", { number: String(sourcePr.number) })
            ) : route === "local" ? (
              // One item of the button's row, so the space before the name stays.
              <span>
                <Filled text={t("workspaces.land.on", { base: slot })}>{base}</Filled>
              </span>
            ) : (
              t("workspaces.land.openAndMerge")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
