// The Projects, in the Settings tab (plan step 8.18): each with its folder and
// base branch, moved up or down (the workspace tree's order) and removed.
// Adding one is the workspace tree's.

import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import type { Project } from "@loom/contract";
import { orpc } from "../rpc/client.ts";
import { useSaveSettings } from "../settings/settings-query.ts";
import { moveProject } from "./project-order.ts";
import { useProjects } from "./projects-query.ts";

export function ProjectsSection() {
  const projects = useProjects();
  const save = useSaveSettings();
  const move = (id: string, by: -1 | 1) =>
    projects && save({ projectOrder: moveProject(projects, id, by) });
  return (
    <section aria-labelledby="projects-label" className="flex flex-col gap-2">
      <h2 id="projects-label" className="text-row font-medium">
        Projects
      </h2>
      {projects === undefined ? (
        <p aria-busy="true" className="text-row text-muted-foreground">
          Loading Projects…
        </p>
      ) : projects.length === 0 ? (
        <p className="text-row text-muted-foreground">
          No Projects yet. Add one from the workspace tree.
        </p>
      ) : (
        <ul aria-label="Projects" className="flex flex-col divide-y rounded-lg border">
          {projects.map((project, index) => (
            <ProjectRow
              key={project.id}
              project={project}
              onMove={projects.length > 1 ? move : undefined}
              first={index === 0}
              last={index === projects.length - 1}
            />
          ))}
        </ul>
      )}
      <p className="text-2xs text-muted-foreground">
        A Project is a git repository Loom works in. Removing one leaves its files alone.
      </p>
    </section>
  );
}

function ProjectRow({
  project,
  onMove,
  first,
  last,
}: {
  project: Project;
  onMove?: (id: string, by: -1 | 1) => void;
  first: boolean;
  last: boolean;
}) {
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
        <span className="text-row font-medium">{project.name}</span>
        <span className="truncate font-mono text-2xs text-muted-foreground">{project.path}</span>
      </Link>
      <span className="text-2xs text-muted-foreground">{project.baseBranch}</span>
      {onMove && (
        <div className="flex">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Move ${project.name} up`}
            disabled={first}
            onClick={() => onMove(project.id, -1)}
          >
            <ArrowUp />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Move ${project.name} down`}
            disabled={last}
            onClick={() => onMove(project.id, 1)}
          >
            <ArrowDown />
          </Button>
        </div>
      )}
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
