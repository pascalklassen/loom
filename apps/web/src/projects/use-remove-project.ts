// Removing a Project from Loom, by its "…": its files stay, and the toast
// offers to add it back as it was.

import { toast } from "@loom/ui/components/sonner";
import { hasRepository, type Project } from "@loom/contract";
import { useMutation } from "@tanstack/react-query";
import { orpc } from "../rpc/client.ts";

/** Removes a Project; `pending` while the server works on it. */
export function useRemoveProject(): { remove: (project: Project) => void; pending: boolean } {
  const putBack = useMutation({
    mutationFn: async (project: Project) => {
      const { id: before, name } = project;
      if (!hasRepository(project)) return void (await orpc.project.add.call({ id: before, name }));
      const { path, baseBranch, setupCommand, checkCommand } = project;
      const { id } = await orpc.project.add.call({ id: before, name, path });
      await orpc.project.update.call({ id, baseBranch, setupCommand, checkCommand });
    },
    onError: (error, project) => toast.error(`Couldn't add ${project.name}: ${error.message}`),
  });
  const removal = useMutation({
    mutationFn: (project: Project) => orpc.project.remove.call({ id: project.id }),
    onSuccess: (_, project) =>
      toast(`Removed ${project.name}`, {
        ...(hasRepository(project) ? { description: "Its files are untouched." } : {}),
        action: { label: "Undo", onClick: () => putBack.mutate(project) },
      }),
    onError: (error, project) => toast.error(`Couldn't remove ${project.name}: ${error.message}`),
  });
  return { remove: removal.mutate, pending: removal.isPending };
}
