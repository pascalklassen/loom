// The first time: which Project keeps the daily notes. One press makes the Database for
// them there. Without a Project it makes the first, which then keeps them. What stands
// over the list is for whoever asks.

import type { Page } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { withReason } from "../failure.ts";
import { NewProjectForm } from "../projects/new-project-form.tsx";
import { ProjectMark } from "../projects/project-mark.tsx";
import { useProjects } from "../projects/projects-query.ts";
import { keepIn } from "./daily-notes-query.ts";

export function ProjectsToKeepThem({
  onKept,
  onCancel,
}: {
  onKept?: (database: Page) => void;
  /** For whoever picked another one: back to the Database in the Trash. */
  onCancel?: () => void;
}) {
  if (!onCancel) return <Projects onKept={onKept} />;
  return (
    <>
      <p className="text-row text-muted-foreground">{t("dailyNotes.soFar")}</p>
      <Projects onKept={onKept} />
      <Button
        type="button"
        variant="ghost"
        className="-ml-2.5 self-start touch:-ml-3.5"
        onClick={onCancel}
      >
        {t("common.cancel")}
      </Button>
    </>
  );
}

function Projects({ onKept }: { onKept?: (database: Page) => void }) {
  const queryClient = useQueryClient();
  const projects = useProjects();
  const keep = useMutation({
    networkMode: "always",
    mutationFn: (projectId: string) => keepIn(queryClient, projectId),
    onSuccess: onKept,
  });
  if (!projects) return null;
  if (projects.length === 0) {
    return (
      <NewProjectForm
        nameOnly
        heading={(nameId) => (
          <label htmlFor={nameId} className="text-row text-foreground">
            {t("home.firstProject")}
          </label>
        )}
        onMade={({ id }) => keep.mutate(id)}
      />
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <ul aria-label={t("things.projects")} className="-mx-2 flex flex-col">
        {projects.map((project) => (
          <li key={project.id}>
            <button
              type="button"
              disabled={keep.isPending}
              onClick={() => keep.mutate(project.id)}
              className="flex min-h-list-row w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-row font-medium text-strong outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <ProjectMark project={project} />
              <span className="min-w-0 wrap-anywhere">{project.name}</span>
            </button>
          </li>
        ))}
      </ul>
      {keep.isError && (
        <p role="alert" className="text-row wrap-anywhere text-destructive">
          {withReason(t("dailyNotes.makeFailed"), keep.error)}
        </p>
      )}
    </div>
  );
}
