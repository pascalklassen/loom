// Removing a Project from Loom, from Settings or the sidebar: its files stay,
// and the toast offers to add it back.

import { toast } from "@loom/ui/components/sonner";
import type { Project } from "@loom/contract";
import { useMutation } from "@tanstack/react-query";
import { orpc } from "../rpc/client.ts";

/** Removes a Project; `pending` while the server works on it. */
export function useRemoveProject(): { remove: (project: Project) => void; pending: boolean } {
  const add = useMutation(orpc.project.add.mutationOptions());
  const removal = useMutation({
    mutationFn: (project: Project) => orpc.project.remove.call({ id: project.id }),
    onSuccess: (_, project) =>
      toast(`Removed ${project.name}`, {
        description: "Its files are untouched.",
        action: { label: "Undo", onClick: () => add.mutate({ path: project.path }) },
      }),
    onError: (error, project) => toast.error(`Couldn't remove ${project.name}: ${error.message}`),
  });
  return { remove: removal.mutate, pending: removal.isPending };
}
