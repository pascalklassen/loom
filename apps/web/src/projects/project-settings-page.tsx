// A Project's settings: what it is called, the branch its Workspaces start
// from, and its setup and check commands. Setup runs once in each new Worktree;
// the check says whether a Workspace's change is fit to land. Without a
// repository it has a name, what Claude is to keep to in its chats, and the way to add
// one. With one, the repository's CLAUDE.md says that; instructions from before stay here
// for as long as there are any.

import { t } from "@loom/language";
import {
  hasRepository,
  maxInstructions,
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
import { Textarea } from "@loom/ui/components/textarea";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, GitBranch } from "lucide-react";
import { useState, type ReactNode } from "react";
import { CodeSpans } from "../code/code-spans.tsx";
import { withReason } from "../failure.ts";
import { orpc } from "../rpc/client.ts";
import { useNew } from "../shell/new-store.ts";
import { Note } from "../shell/note.tsx";
import { Gone } from "../shell/nothing-here.tsx";
import { Page } from "../shell/page.tsx";
import { useBaseBranches } from "../workspaces/create-from.tsx";
import { projectsQuery, useProjects } from "./projects-query.ts";

export function ProjectSettingsPage({ projectId }: { projectId: string }) {
  const projects = useProjects();
  const project = projects?.find((candidate) => candidate.id === projectId);
  if (!projects) return <Note busy>{t("projects.loading")}</Note>;
  if (!project) return <Gone note={t("projects.gone")} />;
  return (
    <Page title={t("things.projectSettings")}>
      <ProjectSettingsForm key={project.id} project={project} />
    </Page>
  );
}

/** What the person changed in the form and hasn't saved. */
type Typed = { [Field in keyof Omit<ProjectUpdateInput, "id">]?: string };

function ProjectSettingsForm({ project }: { project: Project }) {
  const stored = {
    name: project.name,
    // Without a repository there is none.
    baseBranch: project.baseBranch,
    setupCommand: project.setupCommand ?? "",
    checkCommand: project.checkCommand ?? "",
    instructions: project.instructions ?? "",
  };
  // Every other field shows what is stored, so it follows what another window saves.
  const [typed, setTyped] = useState<Typed>({});
  const type = (field: keyof Typed, value: string) =>
    setTyped((now) => {
      const next = { ...now, [field]: value };
      if (value === stored[field]) delete next[field];
      return next;
    });
  const {
    name,
    baseBranch,
    setupCommand: setup,
    checkCommand: check,
    instructions,
  } = { ...stored, ...typed };
  const queryClient = useQueryClient();
  const update = useMutation({
    ...orpc.project.update.mutationOptions(),
    onSuccess: (saved) => {
      toast.success(t("projects.saved"));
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
    ...(instructions.trim() !== (project.instructions ?? "") ? { instructions } : {}),
  };
  const canSave = Object.keys(changes).length > 0 && name.trim() !== "";

  const save = () =>
    update.mutate(
      { id: project.id, ...changes },
      {
        onSuccess: (answer) => {
          // Unless something newer has reached the list already.
          queryClient.setQueryData<Project[]>(projectsQuery.queryKey, (all) =>
            all?.map((each) => (each === project ? answer : each)),
          );
          // What was typed on meanwhile stays.
          setTyped((now) =>
            Object.fromEntries(
              Object.entries(now).filter(([field, value]) => value !== typed[field as keyof Typed]),
            ),
          );
        },
      },
    );

  return (
    <form
      aria-label={t("things.projectSettings")}
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSave && !update.isPending) save();
      }}
    >
      <Field
        label={t("projects.name")}
        note={hasRepository(project) ? t("projects.folderKeepsName") : t("projects.whatLoomCalls")}
      >
        <Input
          value={name}
          maxLength={200}
          onChange={(event) => type("name", event.target.value)}
        />
      </Field>
      {(!hasRepository(project) || project.instructions !== null) && (
        <Field label={t("projects.instructions")} note={t("projects.instructionsAbout")}>
          <Textarea
            placeholder={t("projects.instructionsExample")}
            value={instructions}
            maxLength={maxInstructions}
            className="max-h-96"
            onChange={(event) => type("instructions", event.target.value)}
          />
        </Field>
      )}
      {baseBranch !== null && (
        <>
          <div className="flex flex-col items-start gap-1.5">
            <span className="text-row font-medium">{t("projects.baseBranch")}</span>
            <BaseBranchField
              projectId={project.id}
              value={baseBranch}
              onChange={(branch) => type("baseBranch", branch)}
            />
            <span className="text-2xs text-muted-foreground">{t("projects.baseBranchAbout")}</span>
          </div>
          <Field label={t("projects.setup")} note={t("projects.setupAbout")}>
            <Input
              placeholder={exampleCommands.setup}
              spellCheck={false}
              value={setup}
              onChange={(event) => type("setupCommand", event.target.value)}
            />
          </Field>
          <Field label={t("projects.check")} note={t("projects.checkAbout")}>
            <Input
              placeholder={exampleCommands.check}
              spellCheck={false}
              value={check}
              onChange={(event) => type("checkCommand", event.target.value)}
            />
          </Field>
        </>
      )}
      {update.isError && (
        <p role="alert" className="text-row text-destructive">
          <CodeSpans text={withReason(t("projects.saveFailed"), update.error)} />
        </p>
      )}
      <Button type="submit" className="self-start" disabled={!canSave || update.isPending}>
        {update.isPending ? t("projects.saving") : t("common.save")}
      </Button>
      {hasRepository(project) ? (
        <dl className="flex flex-col gap-1 border-t pt-5 text-row">
          <dt className="font-medium">{t("projects.folder")}</dt>
          <dd className="font-mono text-xs break-all text-muted-foreground">{project.path}</dd>
        </dl>
      ) : (
        <div className="flex flex-col items-start gap-1.5 border-t pt-5">
          <span className="text-row font-medium">{t("projects.repository")}</span>
          <span className="text-row text-muted-foreground">{t("projects.noRepository")}</span>
          <Button
            type="button"
            variant="outline"
            onClick={() => useNew.getState().setRepositoryFor(project.id)}
          >
            {t("projects.addRepositoryMenu")}
          </Button>
        </div>
      )}
    </form>
  );
}

/** Commands are the same in any language. */
const exampleCommands = { setup: "pnpm install", check: "pnpm check" };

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
          aria-label={t("projects.baseBranchIs", { branch: value })}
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
                <span className="text-2xs text-muted-foreground">{t("projects.notOnOrigin")}</span>
              )}
              {branch.name === value && <Check aria-hidden />}
            </DropdownMenuItem>
          ))
        ) : (
          <DropdownMenuItem disabled>{t("projects.readingBranches")}</DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
