// "Add a repository…", in the "…" of a Project without one: its folder. The
// Project has code and Workspaces from then on.

import type { Project } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@loom/ui/components/dialog";
import { toast } from "@loom/ui/components/sonner";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { whyFailed } from "../failure.ts";
import { orpc } from "../rpc/client.ts";
import { RepositoryFolder } from "./repository-folder.tsx";

export function AddRepositoryDialog({
  project,
  onClose,
}: {
  /** The Project it is for; null while it is closed. */
  project: Project | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={project !== null} onOpenChange={(open) => open || onClose()}>
      <DialogContent>
        {project && <AddRepositoryForm project={project} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function AddRepositoryForm({ project, onClose }: { project: Project; onClose: () => void }) {
  const [folder, setFolder] = useState("");
  const add = useMutation({
    ...orpc.project.addRepository.mutationOptions(),
    onSuccess: ({ name }) => {
      toast.success(`${name} has a repository now`);
      onClose();
    },
  });
  return (
    <form
      aria-label="Add a repository"
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        if (folder.trim() && !add.isPending) add.mutate({ id: project.id, path: folder });
      }}
    >
      <DialogHeader>
        <DialogTitle className="mr-6">Add a repository to {project.name}</DialogTitle>
        <DialogDescription>
          The Project then has code and Workspaces. The folder's files stay where they are.
        </DialogDescription>
      </DialogHeader>
      <RepositoryFolder
        value={folder}
        onChange={(next) => {
          setFolder(next);
          if (add.isError) add.reset();
        }}
        problem={add.isError ? whyFailed(add.error) : undefined}
        disabled={add.isPending}
      />
      <DialogFooter>
        <Button type="submit" disabled={!folder.trim() || add.isPending}>
          Add repository
        </Button>
      </DialogFooter>
    </form>
  );
}
