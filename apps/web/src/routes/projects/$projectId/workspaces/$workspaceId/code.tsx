import { createFileRoute } from "@tanstack/react-router";
import { codeSearch } from "../../../../../search.ts";
import { Workbench } from "../../../../../workbench/workbench.tsx";

/** A Workspace's Worktree in Code, with its own stored layout. */
export const Route = createFileRoute("/projects/$projectId/workspaces/$workspaceId/code")({
  validateSearch: codeSearch,
  component: function WorkspaceCodeRoute() {
    return <Workbench {...Route.useParams()} {...Route.useSearch()} />;
  },
});
