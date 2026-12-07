import { createFileRoute, Link } from "@tanstack/react-router";
import { placeholderProjects } from "../../shell/placeholder-data.ts";
import { PlaceholderPage } from "../../shell/placeholder-page.tsx";

export const Route = createFileRoute("/projects/")({ component: Projects });

function Projects() {
  return (
    <PlaceholderPage title="Projects" note="Adding and listing real Projects arrives in phase 3.">
      <ul className="flex flex-col divide-y rounded-lg border">
        {placeholderProjects.map((project) => (
          <li key={project.id}>
            <Link
              to="/projects/$projectId"
              params={{ projectId: project.id }}
              className="flex items-center justify-between px-4 py-3 text-sm hover:bg-accent hover:text-accent-foreground"
            >
              <span className="font-medium">{project.name}</span>
              <span className="text-2xs text-muted-foreground">
                {project.chats.length} {project.chats.length === 1 ? "chat" : "chats"}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </PlaceholderPage>
  );
}
