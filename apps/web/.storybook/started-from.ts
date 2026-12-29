// Workspaces started from a Page, for the stories of what the Page shows of them.

import type { Page, Workspace } from "@loom/contract";
import { seeded } from "./app-at.ts";
import { workspaces, workspaceSessions } from "./sidebar-data.ts";
import { seedWorkspaceStream, workspacesQuery } from "../src/workspaces/workspaces-query.ts";

/** The Workspace, started from this Page. */
export const from = (
  page: Page,
  workspace: Workspace,
  more: Partial<Workspace> = {},
): Workspace => ({
  ...workspace,
  source: { kind: "page", pageId: page.id },
  ...more,
});

/** One of those the sidebar has. */
export const of = (id: string) => workspaces.find((each) => each.id === id)!;

/** These start from the Page, beside those the sidebar has. */
export const withStarted = (...started: Workspace[]) =>
  seeded((queryClient) => {
    queryClient.setQueryData<Workspace[]>(workspacesQuery.queryKey, (all) => [
      ...all!.filter(({ id }) => started.every((each) => each.id !== id)),
      ...started,
    ]);
    const undo = started.map((workspace) =>
      seedWorkspaceStream({
        workspace,
        output: { setup: "", check: "" },
        sessions: workspaceSessions.filter(({ workspaceId }) => workspaceId === workspace.id),
      }),
    );
    return () => {
      for (const each of undo) each();
    };
  });
