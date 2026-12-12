// A Project's setup and check commands (docs/decisions/worktrees.md): stored
// in Loom, typed by the person. Setup runs once in each new Worktree; the
// check says whether a workspace's change is fit to land (plan step 5.5).

import { Button } from "@loom/ui/components/button";
import { Input } from "@loom/ui/components/input";
import { toast } from "@loom/ui/components/sonner";
import type { Project } from "@loom/contract";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { orpc } from "../rpc/client.ts";

export function ProjectCommandsForm({ project }: { project: Project }) {
  const [setup, setSetup] = useState(project.setupCommand ?? "");
  const [check, setCheck] = useState(project.checkCommand ?? "");
  const update = useMutation({
    ...orpc.project.update.mutationOptions(),
    onSuccess: () => toast.success("Commands saved"),
    onError: () => toast.error("Couldn't save the commands"),
  });
  const changed =
    setup.trim() !== (project.setupCommand ?? "") || check.trim() !== (project.checkCommand ?? "");

  return (
    <form
      aria-label="Commands"
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        update.mutate({ id: project.id, setupCommand: setup, checkCommand: check });
      }}
    >
      <label className="flex flex-col gap-1 text-row">
        Setup command
        <Input
          placeholder="pnpm install"
          value={setup}
          onChange={(event) => setSetup(event.target.value)}
        />
        <span className="text-2xs text-muted-foreground">
          Runs once in each new Worktree, before the agent starts.
        </span>
      </label>
      <label className="flex flex-col gap-1 text-row">
        Check command
        <Input
          placeholder="pnpm check"
          value={check}
          onChange={(event) => setCheck(event.target.value)}
        />
        <span className="text-2xs text-muted-foreground">
          Says whether a workspace's change is ready to land.
        </span>
      </label>
      <div>
        <Button type="submit" size="sm" variant="outline" disabled={!changed || update.isPending}>
          {update.isPending ? "Saving…" : "Save commands"}
        </Button>
      </div>
    </form>
  );
}
