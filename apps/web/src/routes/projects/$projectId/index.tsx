import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { Link2, PanelRight } from "lucide-react";
import { projectsQuery, useProjects } from "../../../projects/projects-query.ts";
import { SessionStateIcon, stateLabel } from "../../../chats/chat-view.tsx";
import { NewChatComposer, NewWorkspaceComposer } from "../../../chats/composer.tsx";
import { useProjectChats, useSessions } from "../../../chats/sessions-query.ts";
import { ProjectCommandsForm } from "../../../projects/project-commands-form.tsx";
import { WorkspaceStateIcon, workspaceStateLabel } from "../../../workspaces/workspace-state.tsx";
import { useProjectWorkspaces } from "../../../workspaces/workspaces-query.ts";
import { PlaceholderPage } from "../../../shell/placeholder-page.tsx";

export const Route = createFileRoute("/projects/$projectId/")({
  loader: async ({ params, context }) => {
    const projects = await context.queryClient.ensureQueryData(projectsQuery);
    if (!projects.some((project) => project.id === params.projectId)) throw notFound();
  },
  component: ProjectPage,
});

/** Copies this place's address; the toast says whether it worked. */
async function copyLink() {
  try {
    await navigator.clipboard.writeText(location.href);
    toast.success("Link copied");
  } catch {
    toast.error("Couldn't copy the link");
  }
}

function ProjectPage() {
  const { projectId } = Route.useParams();
  const project = useProjects()?.find((candidate) => candidate.id === projectId);
  const chats = useProjectChats(projectId);
  const workspaces = useProjectWorkspaces(projectId);
  const sessions = useSessions();
  if (!project) {
    return (
      <PlaceholderPage title="Project removed" note="This Project is no longer in Loom.">
        <Link to="/projects" className="text-row text-link underline-offset-4 hover:underline">
          Go to Projects
        </Link>
      </PlaceholderPage>
    );
  }

  return (
    <PlaceholderPage
      title={project.name}
      note="A workspace makes one change in its own Worktree and branch. A Chat works in the Project's folder."
    >
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-row">
        <dt className="text-muted-foreground">Folder</dt>
        <dd className="font-mono">{project.path}</dd>
        <dt className="text-muted-foreground">Base branch</dt>
        <dd className="font-mono">{project.baseBranch}</dd>
      </dl>
      <div>
        <Button variant="outline" size="sm" onClick={() => void copyLink()}>
          <Link2 />
          Copy link
        </Button>
      </div>
      <h2 className="pt-2 text-row font-semibold">Workspaces</h2>
      <NewWorkspaceComposer projectId={project.id} />
      {workspaces.length > 0 && (
        <ul aria-label="Workspaces" className="flex flex-col divide-y rounded-lg border">
          {workspaces.map((workspace) => {
            const session = sessions?.find((candidate) => candidate.id === workspace.sessionId);
            return (
              <li key={workspace.id} className="flex items-center gap-2 px-4 py-2">
                <WorkspaceStateIcon workspace={workspace} session={session} />
                <Link
                  to="/projects/$projectId/workspaces/$workspaceId"
                  params={{ projectId: project.id, workspaceId: workspace.id }}
                  className="min-w-0 flex-1 truncate text-row hover:underline"
                >
                  {workspace.title}
                </Link>
                {workspace.worktree && (
                  <span className="hidden max-w-48 truncate font-mono text-2xs text-muted-foreground sm:inline">
                    {workspace.worktree.branch}
                  </span>
                )}
                <span data-testid="workspace-row-state" className="text-2xs text-muted-foreground">
                  {workspaceStateLabel(workspace, session)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <h2 className="pt-2 text-row font-semibold">Commands</h2>
      <ProjectCommandsForm key={project.id} project={project} />
      <h2 className="pt-2 text-row font-semibold">Chats</h2>
      <NewChatComposer projectId={project.id} />
      {chats.length > 0 && (
        <ul aria-label="Chats" className="flex flex-col divide-y rounded-lg border">
          {chats.map((chat) => (
            <li key={chat.id} className="flex items-center gap-2 px-4 py-2">
              <SessionStateIcon session={chat} />
              <Link
                to="/projects/$projectId/chats/$chatId"
                params={{ projectId: project.id, chatId: chat.id }}
                className="min-w-0 flex-1 truncate text-row hover:underline"
              >
                {chat.title}
              </Link>
              <span className="text-2xs text-muted-foreground">{stateLabel(chat)}</span>
              <Button variant="ghost" size="sm" asChild>
                <Link to="." search={(prev) => ({ ...prev, beside: `chat:${chat.id}` as const })}>
                  <PanelRight />
                  Open beside
                </Link>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </PlaceholderPage>
  );
}
