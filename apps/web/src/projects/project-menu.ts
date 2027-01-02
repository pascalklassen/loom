// What a Project's "…" offers about the Project itself, on its row in the
// sidebar and over its page.

import { t } from "@loom/language";
import {
  directlyIn,
  hasRepository,
  pagesOfExport,
  type ExportOf,
  type Project,
} from "@loom/contract";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { exportItem } from "../export/export-store.ts";
import { importIntoProjectItem } from "../import/import-store.ts";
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
  const hasPages = ({ id }: Project) => pages.some(({ projectId }) => projectId === id);
  const isEmpty = (of: ExportOf) => pagesOfExport(of, pages).length === 0;
  const itemsOf = (project: Project, of: ExportOf): TreeMenuItem[] => [
    {
      label: t("projects.newTemplate"),
      run: () => void newTemplate(router, directlyIn(project.id)),
      separated: true,
    },
    ...(hasRepository(project)
      ? []
      : [
          {
            label: t("projects.addRepositoryMenu"),
            run: () => useNew.getState().setRepositoryFor(project.id),
          },
        ]),
    {
      label: t("things.projectSettings"),
      run: () => void router.navigate(projectSettingsLink(project.id)),
    },
    importIntoProjectItem(project),
    exportItem(of, isEmpty(of) ? t("projects.noPages") : null),
    {
      // It asks first when it holds Pages.
      label: hasPages(project) ? t("projects.removeMenu") : t("projects.remove"),
      run: () => askToRemove(queryClient, project),
      separated: true,
    },
  ];
  return (project) => itemsOf(project, { kind: "project", id: project.id });
}
