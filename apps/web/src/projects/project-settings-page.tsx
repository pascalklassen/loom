// A Project's settings: what it is called, the branch its Workspaces start
// from, and its setup and check commands. Setup runs once in each new Worktree;
// the check says whether a Workspace's change is fit to land. Without a
// repository it has a name, and the way to add one.

import {
  hasRepository,
  type BaseBranches,
  type Project,
  type ProjectUpdateInput,
} from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { Input } from "@loom/ui/components/input";
import { toast } from "@loom/ui/components/sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, GitBranch } from "lucide-react";
import { useState, type ReactNode } from "react";
import { CodeSpans } from "../code/code-spans.tsx";
import { orpc } from "../rpc/client.ts";
import { useNew } from "../shell/new-store.ts";
import { Note } from "../shell/note.tsx";
import { Gone } from "../shell/nothing-here.tsx";
import { Page } from "../shell/page.tsx";
import { useBaseBranches } from "../workspaces/create-from.tsx";
import { useProjects } from "./projects-query.ts";

export function ProjectSettingsPage({ projectId }: { projectId: string }) {
  const projects = useProjects();
  const project = projects?.find((candidate) => candidate.id === projectId);
  if (!projects) return <Note busy>Loading the Project…</Note>;
  if (!project) return <Gone note="This Project is no longer in Loom." />;
  return (
    <Page title="Project settings">
      <ProjectSettingsForm key={project.id} project={project} />
    </Page>
  );
}

function ProjectSettingsForm({ project }: { project: Project }) {
  const [name, setName] = useState(project.name);
  // Null until the person picks another; without a repository there is none.
  const [pickedBranch, setBaseBranch] = useState<string | null>(null);
  const baseBranch = pickedBranch ?? project.baseBranch;
  const [setup, setSetup] = useState(project.setupCommand ?? "");
  const [check, setCheck] = useState(project.checkCommand ?? "");
  const queryClient = useQueryClient();
  const update = useMutation({
    ...orpc.project.update.mutationOptions(),
    onSuccess: (saved) => {
      toast.success("Project settings saved");
      // New Workspace starts from it at once.
      queryClient.setQueryData<BaseBranches>(
        orpc.workspace.baseBranches.queryKey({ input: { projectId: saved.id } }),
        (bases) => bases && { ...bases, default: saved.baseBranch ?? bases.default },
      );
    },
  });
  const changes: Omit<ProjectUpdateInput, "id"> = {
    ...(name.trim() !== project.name ? { name } : {}),
    ...(baseBranch !== null && baseBranch !== project.baseBranch ? { baseBranch } : {}),
    ...(setup.trim() !== (project.setupCommand ?? "") ? { setupCommand: setup } : {}),
    ...(check.trim() !== (project.checkCommand ?? "") ? { checkCommand: check } : {}),
  };
  const canSave = Object.keys(changes).length > 0 && name.trim() !== "";

  return (
    <form
      aria-label="Project settings"
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSave && !update.isPending) update.mutate({ id: project.id, ...changes });
      }}
    >
      <Field
        label="Name"
        note={
          hasRepository(project)
            ? "What Loom calls it. Its folder keeps its own name."
            : "What Loom calls it."
        }
      >
        <Input value={name} maxLength={200} onChange={(event) => setName(event.target.value)} />
      </Field>
      {baseBranch !== null && (
        <>
          <div className="flex flex-col items-start gap-1.5">
            <span className="text-row font-medium">Base branch</span>
            <BaseBranchField projectId={project.id} value={baseBranch} onChange={setBaseBranch} />
            <span className="text-2xs text-muted-foreground">
              New Workspaces start from it and land back onto it. Those already open keep theirs.
            </span>
          </div>
          <Field
            label="Setup command"
            note="Runs once in each new Worktree, before the agent starts."
          >
            <Input
              placeholder="pnpm install"
              spellCheck={false}
              value={setup}
              onChange={(event) => setSetup(event.target.value)}
            />
          </Field>
          <Field label="Check command" note="Says whether a Workspace's change is ready to land.">
            <Input
              placeholder="pnpm check"
              spellCheck={false}
              value={check}
              onChange={(event) => setCheck(event.target.value)}
            />
          </Field>
        </>
      )}
      {update.isError && (
        <p role="alert" className="text-row text-destructive">
          Couldn't save: <CodeSpans text={update.error.message} />
        </p>
      )}
      <Button type="submit" className="self-start" disabled={!canSave || update.isPending}>
        {update.isPending ? "Saving…" : "Save"}
      </Button>
      {hasRepository(project) ? (
        <dl className="flex flex-col gap-1 border-t pt-5 text-row">
          <dt className="font-medium">Folder</dt>
          <dd className="font-mono text-xs break-all text-muted-foreground">{project.path}</dd>
        </dl>
      ) : (
        <div className="flex flex-col items-start gap-1.5 border-t pt-5">
          <span className="text-row font-medium">Repository</span>
          <span className="text-row text-muted-foreground">
            None. With one, the Project has code, chats and Workspaces.
          </span>
          <Button
            type="button"
            variant="outline"
            onClick={() => useNew.getState().setRepositoryFor(project.id)}
          >
            Add a repository…
          </Button>
        </div>
      )}
    </form>
  );
}

function Field({ label, note, children }: { label: string; note: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-row">
      <span className="font-medium">{label}</span>
      {children}
      <span className="text-2xs text-muted-foreground">{note}</span>
    </label>
  );
}

/** One of the branches the repository has, here or on origin. */
function BaseBranchField({
  projectId,
  value,
  onChange,
}: {
  projectId: string;
  value: string;
  onChange: (branch: string) => void;
}) {
  const branches = useBaseBranches(projectId)?.branches;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="max-w-full"
          aria-label={`Base branch: ${value}`}
        >
          <GitBranch />
          <span className="truncate font-mono">{value}</span>
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-72">
        {branches ? (
          branches.map((branch) => (
            <DropdownMenuItem key={branch.name} onSelect={() => onChange(branch.name)}>
              <span className="flex-1 font-mono">{branch.name}</span>
              {!branch.remote && (
                <span className="text-2xs text-muted-foreground">not on origin</span>
              )}
              {branch.name === value && <Check aria-hidden />}
            </DropdownMenuItem>
          ))
        ) : (
          <DropdownMenuItem disabled>Reading the branches…</DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
