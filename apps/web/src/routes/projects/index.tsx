import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import { useMutation } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import type { Project } from "@loom/contract";
import { AddProjectForm } from "../../projects/add-project-form.tsx";
import { moveProject } from "../../projects/project-order.ts";
import { useProjects } from "../../projects/projects-query.ts";
import { orpc } from "../../rpc/client.ts";
import { DoctorChecks } from "../../doctor/doctor-checks.tsx";
import { useSaveSettings, useSettings } from "../../settings/settings-query.ts";
import { PageFrame } from "../../workbench/page-frame.tsx";
import { PlaceholderPage } from "../../workbench/placeholder-page.tsx";

export const Route = createFileRoute("/projects/")({ component: Projects });

function Projects() {
  const projects = useProjects();
  const settings = useSettings();
  const save = useSaveSettings();
  const move = (id: string, by: -1 | 1) =>
    projects && save({ projectOrder: moveProject(projects, id, by) });
  return (
    <PageFrame>
      <PlaceholderPage
        title="Projects"
        note="A Project is a git repository Loom works in. Removing one leaves its files alone."
      >
        {settings?.firstRunDone === false && (
          <section
            aria-label="Before you start"
            className="flex flex-col gap-3 rounded-lg border bg-card p-4"
          >
            <h2 className="text-row font-semibold">Before you start</h2>
            <p className="text-row text-muted-foreground">
              Loom checks what it needs on this machine. Fix what fails, or come back to it later on
              the Doctor page.
            </p>
            <DoctorChecks omit={["path", "remote-access"]} />
            <div>
              <Button size="sm" onClick={() => save({ firstRunDone: true })}>
                Done
              </Button>
            </div>
          </section>
        )}
        <AddProjectForm />
        {projects === undefined ? (
          <p aria-busy="true" className="text-row text-muted-foreground">
            Loading Projects…
          </p>
        ) : projects.length === 0 ? (
          <p className="text-row text-muted-foreground">No Projects yet.</p>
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
      </PlaceholderPage>
    </PageFrame>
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
