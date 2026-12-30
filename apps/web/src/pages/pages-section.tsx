// A Project's Pages on its own page: every one but rows, however deep, and those of its
// Workspaces, also closed ones, which have no place in the tree. The one that
// changed last is on top. It is there while empty too, with the way to a first one.

import {
  directlyIn,
  outsideTemplates,
  pagesAbove,
  pageTitle,
  type PagePlace,
} from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { useIsMutating, useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { orpc } from "../rpc/client.ts";
import { pageLink } from "../shell/links.ts";
import { PageRow, PageRows } from "../shell/page-rows.tsx";
import { PageSection } from "../shell/page.tsx";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { PageIcon } from "./page-icon.tsx";
import { newPage, usePages, withoutRows } from "./pages-query.ts";

export function PagesSection({ projectId }: { projectId: string }) {
  const workspaces = useQuery(workspacesQuery).data ?? [];
  const all = usePages();
  if (!all) return null;
  const pages = outsideTemplates(withoutRows(all))
    .filter((page) => page.projectId === projectId)
    .toSorted((a, b) => b.updatedAt - a.updatedAt);
  return (
    <PageSection title={t("pages.title")}>
      {pages.length > 0 && (
        <PageRows label={t("pages.title")}>
          {pages.map((page) => (
            <PageRow
              key={page.id}
              icon={<PageIcon {...page} />}
              title={pageTitle(page)}
              link={pageLink(page)}
              where={[
                ...workspaces.filter(({ id }) => id === page.workspaceId).map(({ title }) => title),
                ...pagesAbove(all, page).map(pageTitle),
              ].join(" › ")}
              at={page.updatedAt}
            />
          ))}
        </PageRows>
      )}
      <NewPageButton place={directlyIn(projectId)} />
    </PageSection>
  );
}

function NewPageButton({ place }: { place: PagePlace }) {
  const router = useRouter();
  const making = useIsMutating({ mutationKey: orpc.page.create.mutationKey() }) > 0;
  return (
    <Button
      variant="ghost"
      className="-ml-2.5 self-start"
      disabled={making}
      onClick={() => void newPage(router, place)}
    >
      <Plus />
      {t("shell.newPage")}
    </Button>
  );
}
