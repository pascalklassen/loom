// The first time: which Project keeps the daily notes. One press makes the Database for
// them there. What stands over the list is for whoever asks (`whichProject`).

import type { Page } from "@loom/contract";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ProjectMark } from "../projects/project-mark.tsx";
import { useProjects } from "../projects/projects-query.ts";
import { whyFailed } from "../rpc/connection.ts";
import { asSentence } from "../words.ts";
import { keepIn } from "./daily-notes-query.ts";

export const whichProject = {
  question: "Which Project keeps your daily notes?",
  note: "Loom makes a Database for them there. You can move it later.",
};

export function ProjectsToKeepThem({ onKept }: { onKept?: (database: Page) => void }) {
  const queryClient = useQueryClient();
  const projects = useProjects() ?? [];
  const keep = useMutation({
    networkMode: "always",
    mutationFn: (projectId: string) => keepIn(queryClient, projectId),
    onSuccess: onKept,
  });
  return (
    <div className="flex flex-col gap-2">
      <ul aria-label="Projects" className="-mx-2 flex flex-col">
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
          Couldn't make the Database. {asSentence(whyFailed(keep.error))}
        </p>
      )}
    </div>
  );
}
