// What a Project's "…" offers about the Project itself, on its row in the
// sidebar and over its page.

import { hasRepository, type Project } from "@loom/contract";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { exportItem } from "../export/export-store.ts";
import { usePages } from "../pages/pages-query.ts";
import { projectSettingsLink } from "../shell/links.ts";
import { useNew } from "../shell/new-store.ts";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { askToRemove } from "./remove-project-store.ts";

export function useProjectMenu(): (project: Project) => TreeMenuItem[] {
  const router = useRouter();
  const queryClient = useQueryClient();
  const pages = usePages() ?? [];
  const hasPages = ({ id }: Project) => pages.some(({ projectId }) => projectId === id);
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
    exportItem({ kind: "project", id: project.id }, hasPages(project) ? null : "It has no Pages."),
    {
      // It asks first when it holds Pages.
      label: hasPages(project) ? "Remove from Loom…" : "Remove from Loom",
      run: () => askToRemove(queryClient, project),
      separated: true,
    },
  ];
}
