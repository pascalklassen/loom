// "Start Workspace" on a Page: New Workspace opens with the Page picked, its title as
// the name and a first message, so Enter starts it. While one is open from the Page it
// says "Open Workspace" and goes there, for a Page has one at a time.

import { openWorkspaceFrom, type Page } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { GitPullRequestArrow } from "lucide-react";
import { workspaceLink } from "../shell/links.ts";
import { useNew } from "../shell/new-store.ts";
import { fillInPick } from "./filling-in.ts";
import { workspacesQuery } from "./workspaces-query.ts";

/** Null for a Database, which is a list and no change to make, for a Template, and until it is known which it is. */
export function useStartWorkspace(page: Page): { label: string; run: () => void } | null {
  const router = useRouter();
  const workspaces = useQuery(workspacesQuery).data;
  if (page.database || page.template !== undefined || !workspaces) return null;
  const open = openWorkspaceFrom(workspaces, page.id);
  if (open) {
    return { label: t("workspaces.open"), run: () => void router.navigate(workspaceLink(open)) };
  }
  return {
    label: t("workspaces.start"),
    run: () => {
      fillInPick(page.projectId, { kind: "page", page });
      useNew.getState().setWorkspaceIn(page.projectId);
    },
  };
}

/** In the top bar, which has no room for it on a phone: there it is in the Page's "…". */
export function StartWorkspaceButton({ page }: { page: Page }) {
  const start = useStartWorkspace(page);
  if (!start) return null;
  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={start.label}
      title={start.label}
      className="max-md:hidden"
      onClick={start.run}
    >
      <GitPullRequestArrow />
      <span className="hidden @2xl/bar:inline">{start.label}</span>
    </Button>
  );
}
