// The right area's Agent panel. Until its Transcript and threads arrive (plan
// step 8.4), it holds what the older pages showed for the place: a Workspace's
// page (its Session, Check, Land and Close), or a Project's Chats and Commands.

import { toast } from "@loom/ui/components/sonner";
import { Button } from "@loom/ui/components/button";
import { Link } from "@tanstack/react-router";
import { Link2 } from "lucide-react";
import { SessionStateIcon, stateLabel } from "../chats/chat-view.tsx";
import { NewChatComposer } from "../chats/composer.tsx";
import { useProjectChats } from "../chats/sessions-query.ts";
import { ProjectCommandsForm } from "../projects/project-commands-form.tsx";
import { useProjects } from "../projects/projects-query.ts";
import { WorkspaceView } from "../workspaces/workspace-view.tsx";
import { useWorkbenchPlace } from "./place.ts";

export function AgentPanel() {
  const { projectId, workspaceId } = useWorkbenchPlace();
  if (workspaceId) {
    // Keyed, so moving to another Workspace starts from that Workspace's own state.
    return <WorkspaceView key={workspaceId} workspaceId={workspaceId} />;
  }
  if (projectId) return <ProjectPanel projectId={projectId} />;
  return (
    <p className="p-4 text-row text-muted-foreground">
      Choose a Workspace or a Project in the workspace tree.
    </p>
  );
}

/** Copies this place's address; the toast says whether it worked. */
async function copyLink() {
  try {
    await navigator.clipboard.writeText(location.href);
    toast.success("Link copied");
  } catch {
    toast.error("Couldn't copy the link");
  }
}

/** A Project's main checkout: its folder, its Commands and its Chats. */
function ProjectPanel({ projectId }: { projectId: string }) {
  const project = useProjects()?.find((candidate) => candidate.id === projectId);
  const chats = useProjectChats(projectId);
  if (!project) {
    return <p className="p-4 text-row text-muted-foreground">This Project is no longer in Loom.</p>;
  }
  return (
    <div className="flex flex-col gap-4 p-4">
      <h1 className="text-row font-semibold">{project.name}</h1>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-row">
        <dt className="text-muted-foreground">Folder</dt>
        <dd className="min-w-0 truncate font-mono">{project.path}</dd>
        <dt className="text-muted-foreground">Base branch</dt>
        <dd className="font-mono">{project.baseBranch}</dd>
      </dl>
      <div>
        <Button variant="outline" size="sm" onClick={() => void copyLink()}>
          <Link2 />
          Copy link
        </Button>
      </div>
      <h2 className="pt-2 text-row font-semibold">Chats</h2>
      <NewChatComposer projectId={project.id} />
      {chats.length > 0 && (
        <ul aria-label="Chats" className="flex flex-col divide-y rounded-lg border">
          {chats.map((chat) => (
            <li key={chat.id} className="flex items-center gap-2 px-3 py-2">
              <SessionStateIcon session={chat} />
              <Link
                to="/projects/$projectId/chats/$chatId"
                params={{ projectId: project.id, chatId: chat.id }}
                className="min-w-0 flex-1 truncate text-row hover:underline"
              >
                {chat.title}
              </Link>
              <span className="text-2xs text-muted-foreground">{stateLabel(chat)}</span>
            </li>
          ))}
        </ul>
      )}
      <h2 className="pt-2 text-row font-semibold">Commands</h2>
      <ProjectCommandsForm key={project.id} project={project} />
    </div>
  );
}
