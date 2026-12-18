// Removing a Project from Loom, from Settings or the workspace tree: its files
// stay, and the toast offers to add it back.

import { toast } from "@loom/ui/components/sonner";
import type { Project } from "@loom/contract";
import { useMutation } from "@tanstack/react-query";
import { orpc } from "../rpc/client.ts";

/** Removes `project`; `pending` while the server works on it. */
export function useRemoveProject(project: Project): { remove: () => void; pending: boolean } {
  const add = useMutation(orpc.project.add.mutationOptions());
  const removal = useMutation({
    ...orpc.project.remove.mutationOptions(),
    onSuccess: () =>
      toast(`Removed ${project.name}`, {
        description: "Its files are untouched.",
        action: { label: "Undo", onClick: () => add.mutate({ path: project.path }) },
      }),
    onError: (error) => toast.error(`Couldn't remove ${project.name}: ${error.message}`),
  });
  return { remove: () => removal.mutate({ id: project.id }), pending: removal.isPending };
}
