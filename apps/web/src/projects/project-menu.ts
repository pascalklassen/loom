// What a Project's "…" offers about the Project itself, on its row in the
// sidebar and over its page.

import { hasRepository, type Project } from "@loom/contract";
import { useRouter } from "@tanstack/react-router";
import { projectSettingsLink } from "../shell/links.ts";
import { useNew } from "../shell/new-store.ts";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { useRemoveProject } from "./use-remove-project.ts";

export function useProjectMenu(): (project: Project) => TreeMenuItem[] {
  const router = useRouter();
  const { remove } = useRemoveProject();
  return (project) => [
    ...(hasRepository(project)
      ? []
      : [
          {
            label: "Add a repository…",
            run: () => useNew.getState().setRepositoryFor(project.id),
            separated: true,
          },
        ]),
    {
      label: "Project settings",
      run: () => void router.navigate(projectSettingsLink(project.id)),
      separated: hasRepository(project),
    },
    {
      label: "Remove from Loom",
      run: () => remove(project),
      destructive: true,
      separated: true,
    },
  ];
}
