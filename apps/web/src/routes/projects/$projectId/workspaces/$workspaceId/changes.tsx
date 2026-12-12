import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";

// The routed Changes page gave way to the workbench's Changes panel and diff
// tabs (plan step 8.9): an old link opens the Workspace, and the file it named
// in a diff tab.
export const Route = createFileRoute("/projects/$projectId/workspaces/$workspaceId/changes")({
  validateSearch: z.object({ file: z.string().min(1).optional().catch(undefined) }),
  beforeLoad: ({ params, search }) => {
    throw redirect({
      to: "/projects/$projectId/workspaces/$workspaceId",
      params,
      search: search.file ? { tab: `diff:${search.file}` } : {},
      replace: true,
    });
  },
});
