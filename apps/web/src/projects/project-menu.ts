// What a Project's "…" offers about the Project itself, on its row in the
// sidebar and over its page.

import { directlyIn, hasRepository, type Project } from "@loom/contract";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { usePages } from "../pages/pages-query.ts";
import { newTemplate } from "../pages/template-changes.ts";
import { projectSettingsLink } from "../shell/links.ts";
import { useNew } from "../shell/new-store.ts";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { askToRemove } from "./remove-project-store.ts";

export function useProjectMenu(): (project: Project) => TreeMenuItem[] {
  const router = useRouter();
  const queryClient = useQueryClient();
  const pages = usePages() ?? [];
  return (project) => [
    {
      label: "New Template",
      run: () => void newTemplate(router, directlyIn(project.id)),
      separated: true,
    },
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
      // It asks first when it holds Pages.
      label: pages.some(({ projectId }) => projectId === project.id)
        ? "Remove from Loom…"
        : "Remove from Loom",
      run: () => askToRemove(queryClient, project),
      separated: true,
    },
  ];
}
