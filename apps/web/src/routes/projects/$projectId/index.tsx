import { Button } from "@loom/ui/components/button";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { Link2, PanelRight } from "lucide-react";
import { toast } from "@loom/ui/components/sonner";
import { findProject } from "../../../shell/placeholder-data.ts";
import { PlaceholderPage } from "../../../shell/placeholder-page.tsx";

export const Route = createFileRoute("/projects/$projectId/")({
  loader: ({ params }) => {
    const project = findProject(params.projectId);
    if (!project) throw notFound();
    return project;
  },
  component: Project,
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

function Project() {
  const project = Route.useLoaderData();

  return (
    <PlaceholderPage
      title={project.name}
      note="A Project's worktrees, tasks and chats arrive in phases 3 to 5."
    >
      <div>
        <Button variant="outline" size="sm" onClick={() => void copyLink()}>
          <Link2 />
          Copy link
        </Button>
      </div>
      <ul className="flex flex-col divide-y rounded-lg border">
        {project.chats.map((chat) => (
          <li key={chat.id} className="flex items-center gap-2 px-4 py-2">
            <Link
              to="/projects/$projectId/chats/$chatId"
              params={{ projectId: project.id, chatId: chat.id }}
              className="flex-1 text-sm hover:underline"
            >
              {chat.title}
            </Link>
            <Button variant="ghost" size="sm" asChild>
              <Link to="." search={(prev) => ({ ...prev, beside: `chat:${chat.id}` as const })}>
                <PanelRight />
                Open beside
              </Link>
            </Button>
          </li>
        ))}
      </ul>
    </PlaceholderPage>
  );
}
