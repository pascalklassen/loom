import { createFileRoute, notFound, Outlet } from "@tanstack/react-router";
import { useFileEvents } from "../../../../../files/file-events.ts";
import { useGitEvents } from "../../../../../git/git-events.ts";
import { NothingHere } from "../../../../../shell/nothing-here.tsx";
import { workspacesQuery } from "../../../../../workspaces/workspaces-query.ts";

/** Every page of a Workspace: there is nothing at them once it has gone. */
export const Route = createFileRoute("/projects/$projectId/workspaces/$workspaceId")({
  loader: async ({ params, context: { queryClient } }) => {
    const workspaces = await queryClient.ensureQueryData(workspacesQuery);
    const here = workspaces.some(
      ({ id, projectId }) => id === params.workspaceId && projectId === params.projectId,
    );
    if (!here) throw notFound();
  },
  component: function WorkspaceRoute() {
    const { workspaceId } = Route.useParams();
    // Its files follow its Worktree on disk, and its git status the files and
    // the index, on each of its pages: the palette lists both.
    useFileEvents(workspaceId);
    useGitEvents(workspaceId);
    return <Outlet />;
  },
  notFoundComponent: NothingHere,
});
