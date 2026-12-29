// The first time: which Project keeps the daily notes. One press makes the Database for
// them there. Without a Project it makes the first, which then keeps them. What stands
// over the list is for whoever asks (`whichProject`).

import type { Page } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { Input } from "@loom/ui/components/input";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { addMade } from "../live/live-query.ts";
import { ProjectMark } from "../projects/project-mark.tsx";
import { projectsQuery, useProjects } from "../projects/projects-query.ts";
import { orpc } from "../rpc/client.ts";
import { whyFailed } from "../rpc/connection.ts";
import { asSentence } from "../words.ts";
import { keepIn } from "./daily-notes-query.ts";

export const whichProject = {
  question: "Which Project keeps your daily notes?",
  note: "Loom makes a Database for them there. You can move it later.",
};

export function ProjectsToKeepThem({ onKept }: { onKept?: (database: Page) => void }) {
  const queryClient = useQueryClient();
  const projects = useProjects();
  const keep = useMutation({
    networkMode: "always",
    mutationFn: (projectId: string) => keepIn(queryClient, projectId),
    onSuccess: onKept,
  });
  if (!projects) return null;
  if (projects.length === 0) return <FirstProject onMade={(id) => keep.mutate(id)} />;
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

/** The question of an empty Loom (home-page.tsx), as small as what asks here. */
function FirstProject({ onMade }: { onMade: (projectId: string) => void }) {
  const queryClient = useQueryClient();
  const nameId = useId();
  const [name, setName] = useState("");
  const add = useMutation({
    ...orpc.project.add.mutationOptions(),
    networkMode: "always",
    onSuccess: (project) => {
      onMade(project.id);
      addMade(queryClient, projectsQuery, project);
    },
  });
  return (
    <form
      aria-label="New Project"
      className="flex min-w-0 flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() && !add.isPending) add.mutate({ name });
      }}
    >
      <label htmlFor={nameId} className="text-row text-foreground">
        What is your first Project called?
      </label>
      <div className="flex flex-wrap gap-2">
        <Input
          id={nameId}
          className="min-w-56 flex-1"
          placeholder="A thing you build, a place, a subject"
          maxLength={200}
          autoComplete="off"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Button type="submit" disabled={!name.trim() || add.isPending}>
          Create Project
        </Button>
      </div>
      {add.isError && (
        <p role="alert" className="text-row wrap-anywhere text-destructive">
          Couldn't create the Project. {asSentence(whyFailed(add.error))}
        </p>
      )}
    </form>
  );
}
