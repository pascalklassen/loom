// What a Project's "…" offers about the Project itself, on its row in the
// sidebar and over its page.

import type { Project } from "@loom/contract";
import { useRouter } from "@tanstack/react-router";
import { projectSettingsLink } from "../shell/links.ts";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { useRemoveProject } from "./use-remove-project.ts";

export function useProjectMenu(): (project: Project) => TreeMenuItem[] {
  const router = useRouter();
  const { remove } = useRemoveProject();
  return (project) => [
    {
      label: "Project settings",
      run: () => void router.navigate(projectSettingsLink(project.id)),
      separated: true,
    },
    {
      label: "Remove from Loom",
      run: () => remove(project),
      destructive: true,
      separated: true,
    },
  ];
}
