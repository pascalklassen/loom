// A Page's "…" at the top bar's end: about the Page itself. Its row in the
// sidebar offers the same, with its place among the others.

import { insideOf, workspaceStateFacts, type Page } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Ellipsis } from "lucide-react";
import { deletePage } from "../trash/deleting.ts";
import { shortcutLabel } from "../keyboard/shortcut-label.ts";
import { useSettings } from "../settings/settings-query.ts";
import { TreeDropdownItems } from "../shell/tree-menu.tsx";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { askWhereTo } from "./move-page-store.ts";
import { newPage } from "./pages-query.ts";

/** The Workspace a Page is in, if that is closed: it takes no more Pages. */
export function useClosedWorkspaceOf(page: Page) {
  const workspace = useQuery(workspacesQuery).data?.find(({ id }) => id === page.workspaceId);
  return workspace && workspaceStateFacts[workspace.state].ended ? workspace : undefined;
}

export function PageMenu({ page }: { page: Page }) {
  const router = useRouter();
  const keybindings = useSettings()?.keybindings;
  const closed = useClosedWorkspaceOf(page) !== undefined;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Page actions">
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <TreeDropdownItems
        items={[
          {
            label: "New Page inside",
            run: () => void newPage(router, insideOf(page)),
            withheld: closed ? "Its Workspace is closed." : null,
          },
          {
            label: "Move to…",
            run: () => askWhereTo(page.id),
            keys: shortcutLabel("page.move", keybindings),
          },
          {
            label: "Delete",
            run: () => void deletePage(router.options.context.queryClient, page),
            separated: true,
          },
        ]}
      />
    </DropdownMenu>
  );
}
