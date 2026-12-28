import { createFileRoute, redirect } from "@tanstack/react-router";
import { currentAddress, oldSearch } from "../../../../../shell/old-addresses.ts";
import { WorkspacePage } from "../../../../../workspaces/workspace-page.tsx";

export const Route = createFileRoute("/projects/$projectId/workspaces/$workspaceId/")({
  validateSearch: oldSearch,
  beforeLoad: ({ params, search }) => {
    const href = currentAddress(params, search);
    if (href) throw redirect({ href, replace: true });
  },
  component: function WorkspaceIndexRoute() {
    const params = Route.useParams();
    // Keyed, so another Workspace starts from its own state.
    return <WorkspacePage key={params.workspaceId} {...params} />;
  },
});
