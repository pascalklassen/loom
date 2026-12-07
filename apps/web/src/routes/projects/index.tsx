import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import { useMutation } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { X } from "lucide-react";
import type { Project } from "@loom/contract";
import { AddProjectForm } from "../../projects/add-project-form.tsx";
import { useProjects } from "../../projects/projects-query.ts";
import { orpc } from "../../rpc/client.ts";
import { PlaceholderPage } from "../../shell/placeholder-page.tsx";

export const Route = createFileRoute("/projects/")({ component: Projects });

function Projects() {
  const projects = useProjects();
  return (
    <PlaceholderPage
      title="Projects"
      note="A Project is a git repository Loom works in. Removing one leaves its files alone."
    >
      <AddProjectForm />
      {projects === undefined ? (
        <p aria-busy="true" className="text-sm text-muted-foreground">
          Loading Projects…
        </p>
      ) : projects.length === 0 ? (
        <p className="text-sm text-muted-foreground">No Projects yet.</p>
      ) : (
        <ul aria-label="Projects" className="flex flex-col divide-y rounded-lg border">
          {projects.map((project) => (
            <ProjectRow key={project.id} project={project} />
          ))}
        </ul>
      )}
    </PlaceholderPage>
  );
}

function ProjectRow({ project }: { project: Project }) {
  const add = useMutation(orpc.project.add.mutationOptions());
  const remove = useMutation({
    ...orpc.project.remove.mutationOptions(),
    onSuccess: () =>
      toast(`Removed ${project.name}`, {
        description: "Its files are untouched.",
        action: { label: "Undo", onClick: () => add.mutate({ path: project.path }) },
      }),
    onError: (error) => toast.error(`Couldn't remove ${project.name}: ${error.message}`),
  });

  return (
    <li className="flex items-center gap-3 px-4 py-2">
      <Link
        to="/projects/$projectId"
        params={{ projectId: project.id }}
        className="flex min-w-0 flex-1 flex-col hover:underline"
      >
        <span className="text-sm font-medium">{project.name}</span>
        <span className="truncate font-mono text-2xs text-muted-foreground">{project.path}</span>
      </Link>
      <span className="text-2xs text-muted-foreground">{project.baseBranch}</span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Remove ${project.name}`}
        disabled={remove.isPending}
        onClick={() => remove.mutate({ id: project.id })}
      >
        <X />
      </Button>
    </li>
  );
}
