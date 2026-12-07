import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { Link2, PanelRight } from "lucide-react";
import { projectsQuery, useProjects } from "../../../projects/projects-query.ts";
import { SessionStateIcon, stateLabel } from "../../../chats/chat-view.tsx";
import { NewChatComposer } from "../../../chats/composer.tsx";
import { useProjectChats } from "../../../chats/sessions-query.ts";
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
  if (!project) {
    return (
      <PlaceholderPage title="Project removed" note="This Project is no longer in Loom.">
        <Link to="/projects" className="text-sm text-primary underline-offset-4 hover:underline">
          Go to Projects
        </Link>
      </PlaceholderPage>
    );
  }

  return (
    <PlaceholderPage
      title={project.name}
      note="Chats run Claude Code in this folder. Worktrees and tasks arrive in phase 5."
    >
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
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
      <NewChatComposer projectId={project.id} />
      {chats.length > 0 && (
        <ul aria-label="Chats" className="flex flex-col divide-y rounded-lg border">
          {chats.map((chat) => (
            <li key={chat.id} className="flex items-center gap-2 px-4 py-2">
              <SessionStateIcon session={chat} />
              <Link
                to="/projects/$projectId/chats/$chatId"
                params={{ projectId: project.id, chatId: chat.id }}
                className="min-w-0 flex-1 truncate text-sm hover:underline"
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
