// New Workspace (docs/adr/0002-new-workspace-from-a-source.md): two panes. On
// the left, what it is made from (CreateFrom); on the right, the Workspace to
// be: its Project, what was picked, its name, its branch, an optional first
// message, and whether setup runs. Without a first message no agent starts,
// and the Workspace opens for the person to work in. Ctrl+Enter creates from
// anywhere in it; what is filled in stays per Project until a Create succeeds.

import { applyListDelta, branchNameFor, type Workspace } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@loom/ui/components/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { Input } from "@loom/ui/components/input";
import { Kbd } from "@loom/ui/components/kbd";
import { Textarea } from "@loom/ui/components/textarea";
import { cn } from "@loom/ui/lib/class-names";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  ChevronDown,
  CircleDot,
  FolderPlus,
  GitBranch,
  GitPullRequest,
  LoaderCircle,
  Pencil,
  X,
} from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import { AttachFiles, ChipList } from "../chats/composer.tsx";
import { newWorkspaceComposerKey, useComposerStore } from "../chats/composer-store.ts";
import { contextMessage, type ContextChip } from "../chats/context-chips.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { ProjectMark } from "../projects/project-mark.tsx";
import { useProjects } from "../projects/projects-query.ts";
import { orpc } from "../rpc/client.ts";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import { CreateFrom } from "./create-from.tsx";
import {
  useNewWorkspaceDraft,
  useNewWorkspaceStore,
  type NewWorkspaceDraft,
  type Picked,
} from "./new-workspace-store.ts";
import { workspacesQuery } from "./workspaces-query.ts";

const noChips: ContextChip[] = [];

/** Whether what is picked brings its own branch: one of the person's, or a PR's. */
function ownsItsBranch(picked: Picked | null): boolean {
  return picked?.kind === "branch" || (picked?.kind === "source" && picked.source.kind === "pr");
}

/** The title the server would give: the name, else what is picked, else the message's first line. */
function titleOf(draft: NewWorkspaceDraft, message: string): string {
  if (draft.name.trim()) return draft.name.trim();
  if (draft.picked?.kind === "source") return draft.picked.source.title;
  if (draft.picked?.kind === "branch") return draft.picked.name;
  return message.trim().split(/\r?\n/, 1)[0] ?? "";
}

export function NewWorkspaceDialog({
  projectId,
  onProjectChange,
  onClose,
  onAddProject,
}: {
  /** The Project it opens in; null while it is closed. */
  projectId: string | null;
  onProjectChange: (projectId: string) => void;
  onClose: () => void;
  /** Opens Add a Project. */
  onAddProject: () => void;
}) {
  return (
    <Dialog open={projectId !== null} onOpenChange={(open) => open || onClose()}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-3xl max-md:h-svh max-md:max-h-svh max-md:max-w-none">
        {projectId && (
          <NewWorkspaceForm
            key={projectId}
            projectId={projectId}
            onProjectChange={onProjectChange}
            onClose={onClose}
            onAddProject={onAddProject}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function NewWorkspaceForm({
  projectId,
  onProjectChange,
  onClose,
  onAddProject,
}: {
  projectId: string;
  onProjectChange: (projectId: string) => void;
  onClose: () => void;
  onAddProject: () => void;
}) {
  const draft = useNewWorkspaceDraft(projectId);
  const updateDraft = useNewWorkspaceStore((state) => state.update);
  const created = useNewWorkspaceStore((state) => state.created);
  const update = (patch: Partial<NewWorkspaceDraft>) => updateDraft(projectId, patch);
  const composerKey = newWorkspaceComposerKey(projectId);
  const words = useComposerStore((state) => state.words[composerKey] ?? "");
  const chips = useComposerStore((state) => state.chips[composerKey] ?? noChips);
  const setWords = useComposerStore((state) => state.setWords);
  const clearComposer = useComposerStore((state) => state.clearComposer);

  const projects = useProjects() ?? [];
  const project = projects.find((each) => each.id === projectId);
  const workspaces = useQuery(workspacesQuery).data ?? [];
  const workspaceTitles = useMemo(
    () => new Map(workspaces.map((workspace) => [workspace.id, workspace.title])),
    [workspaces],
  );
  const projectNames = useMemo(
    () => new Map(projects.map((each) => [each.id, each.name])),
    [projects],
  );
  const bases = useQuery({
    ...orpc.workspace.baseBranches.queryOptions({ input: { projectId } }),
    staleTime: 30_000,
  }).data;

  const [more, setMore] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const message = contextMessage(chips, words);
  const title = titleOf(draft, words);
  const branchTaken =
    draft.branchName !== null && bases?.branches.some((branch) => branch.name === draft.branchName);
  const canCreate = title !== "" && !branchTaken && draft.branchName !== "";

  const open = (workspace: Pick<Workspace, "id" | "projectId">) =>
    void navigate({
      to: "/projects/$projectId/workspaces/$workspaceId",
      params: { projectId: workspace.projectId, workspaceId: workspace.id },
    });

  const create = useMutation({
    ...orpc.workspace.create.mutationOptions(),
    onSuccess: (workspace) => {
      // The workspace's page checks the list, which the server's delta may not have reached yet.
      queryClient.setQueryData<Workspace[]>(workspacesQuery.queryKey, (list) =>
        list ? applyListDelta(list, { type: "upsert", item: workspace }) : list,
      );
      clearComposer(composerKey);
      created(projectId, more);
      if (more) {
        searchRef.current?.focus();
        return;
      }
      onClose();
      open(workspace);
    },
  });
  const spinner = useAfter(create.isPending, spinnerAfterMs);

  const submit = () => {
    if (!canCreate || create.isPending) return;
    const picked = draft.picked;
    create.mutate({
      projectId,
      ...(draft.name.trim() ? { name: draft.name.trim() } : {}),
      ...(message.text ? { text: message.text } : {}),
      ...(message.images.length > 0 ? { images: message.images } : {}),
      ...(picked?.kind === "source" ? { source: picked.source } : {}),
      ...(picked?.kind === "branch" ? { branch: picked.name } : {}),
      ...(draft.baseBranch && !(picked?.kind === "source" && picked.source.kind === "pr")
        ? { baseBranch: draft.baseBranch }
        : {}),
      // A new branch is made only without a branch or a PR picked.
      ...(draft.branchName && !ownsItsBranch(picked) ? { branchName: draft.branchName } : {}),
      runSetup: draft.runSetup,
    });
  };

  const pick = (picked: Picked) => {
    const named = picked.kind === "source" ? picked.source.title : picked.name;
    update({ picked, query: "", name: named, branchName: null });
    if (picked.kind === "source" && !words.trim()) {
      const { source } = picked;
      setWords(composerKey, `#${source.number} ${source.title}\n${source.url}`);
    }
    messageRef.current?.focus();
  };

  const shortcut = detectPlatform() === "mac" ? "⌘↵" : "Ctrl ↵";
  return (
    <form
      aria-label="New Workspace"
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          submit();
        }
      }}
    >
      <DialogHeader>
        <DialogTitle>New Workspace</DialogTitle>
        <DialogDescription className="sr-only">
          Its own Worktree and branch, made from a name, an issue, a PR or a branch. A first message
          is optional.
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-4 md:grid-cols-2">
        <CreateFrom
          projectId={projectId}
          draft={draft}
          update={update}
          onPick={pick}
          onOpenWorkspace={(workspaceId) => {
            const workspace = workspaces.find((each) => each.id === workspaceId);
            if (!workspace) return;
            onClose();
            open(workspace);
          }}
          workspaceTitles={workspaceTitles}
          onSwitchProject={(other) => {
            updateDraft(other, { query: draft.query, tab: draft.tab });
            onProjectChange(other);
          }}
          projectNames={projectNames}
          next={messageRef}
          inputRef={searchRef}
        />

        <div className="flex min-w-0 flex-col gap-3 md:border-l md:pl-4">
          <div className="flex items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  className="min-w-0 flex-1 justify-start"
                  aria-label={`Project: ${project?.name ?? ""}`}
                >
                  {project && <ProjectMark project={project} />}
                  <span className="flex-1 truncate text-left">{project?.name}</span>
                  <ChevronDown />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {projects.map((each) => (
                  <DropdownMenuItem key={each.id} onSelect={() => onProjectChange(each.id)}>
                    <ProjectMark project={each} />
                    {each.name}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={onAddProject}>
                  <FolderPlus />
                  Add a Project…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Add a Project"
              title="Add a Project"
              onClick={onAddProject}
            >
              <FolderPlus />
            </Button>
          </div>

          <PickedRow picked={draft.picked} onClear={() => update({ picked: null, name: "" })} />

          <Fields
            draft={draft}
            update={update}
            title={title}
            prefix={bases?.prefix ?? null}
            branchTaken={branchTaken ?? false}
          />

          <div className="flex flex-col gap-1">
            {chips.length > 0 && <ChipList composerKey={composerKey} chips={chips} />}
            <Textarea
              ref={messageRef}
              aria-label="First message"
              placeholder="First message (optional). Without one, it opens for you to work in."
              value={words}
              onChange={(event) => setWords(composerKey, event.target.value)}
              className="max-h-48 min-h-20"
            />
            <div className="flex items-center">
              <AttachFiles composerKey={composerKey} />
            </div>
          </div>

          {project?.setupCommand && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={draft.runSetup}
                onChange={(event) => update({ runSetup: event.target.checked })}
                className="size-4 accent-[var(--primary)]"
              />
              <span>
                Run setup{" "}
                <span className="font-mono text-2xs text-muted-foreground">
                  {project.setupCommand}
                </span>
              </span>
            </label>
          )}
        </div>
      </div>

      <DialogFooter className="items-center sm:justify-between">
        <CreateMore on={more} onChange={setMore} />
        {create.isError && (
          <p role="alert" className="min-w-0 flex-1 truncate text-destructive">
            Couldn't create the Workspace: {create.error.message}
          </p>
        )}
        <Button type="submit" disabled={!canCreate || create.isPending}>
          {spinner && <LoaderCircle className="animate-spin" />}
          Create
          <Kbd>{shortcut}</Kbd>
        </Button>
      </DialogFooter>
    </form>
  );
}

/** What the Workspace is made from: an issue, a PR or a branch, removable; or a new branch. */
function PickedRow({ picked, onClear }: { picked: Picked | null; onClear: () => void }) {
  if (!picked) return null;
  const Icon =
    picked.kind === "branch" ? GitBranch : picked.source.kind === "pr" ? GitPullRequest : CircleDot;
  const label =
    picked.kind === "branch" ? picked.name : `#${picked.source.number} ${picked.source.title}`;
  return (
    <div className="flex flex-col gap-1">
      <span className="text-muted-foreground">From</span>
      <span className="inline-flex h-7 max-w-full items-center gap-1.5 self-start rounded-md bg-accent px-2 text-accent-foreground">
        <Icon aria-hidden className="size-3.5 shrink-0" />
        <span className={cn("truncate", picked.kind === "branch" && "font-mono")}>{label}</span>
        <button
          type="button"
          aria-label={`Remove ${label}`}
          onClick={onClear}
          className="rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3.5" />
        </button>
      </span>
    </div>
  );
}

/** The Workspace's name, and the branch it will have, which the person may name exactly. */
function Fields({
  draft,
  update,
  title,
  prefix,
  branchTaken,
}: {
  draft: NewWorkspaceDraft;
  update: (patch: Partial<NewWorkspaceDraft>) => void;
  title: string;
  prefix: string | null;
  branchTaken: boolean;
}) {
  const nameId = useId();
  const branchId = useId();
  const branchError = useId();
  const picked = draft.picked;
  const ownBranch =
    picked?.kind === "branch"
      ? picked.name
      : picked?.kind === "source" && picked.source.kind === "pr"
        ? "The PR's own branch"
        : null;
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
      <label htmlFor={nameId} className="text-muted-foreground">
        Name
      </label>
      <Input
        id={nameId}
        value={draft.name}
        placeholder="From the first message"
        onChange={(event) => update({ name: event.target.value })}
      />
      <label htmlFor={branchId} className="text-muted-foreground">
        Branch
      </label>
      {ownBranch ? (
        <span id={branchId} className="truncate font-mono text-2xs text-muted-foreground">
          {ownBranch}
        </span>
      ) : draft.branchName === null ? (
        <span className="flex min-w-0 items-center gap-1">
          <span id={branchId} className="truncate font-mono text-2xs text-muted-foreground">
            {title ? branchNameFor(prefix, title) : "Named after the Workspace"}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Name the branch"
            title="Name the branch"
            onClick={() => update({ branchName: title ? branchNameFor(prefix, title) : "" })}
          >
            <Pencil />
          </Button>
        </span>
      ) : (
        <span className="flex min-w-0 items-center gap-1">
          <Input
            id={branchId}
            autoFocus
            value={draft.branchName}
            aria-invalid={branchTaken || undefined}
            aria-describedby={branchTaken ? branchError : undefined}
            onChange={(event) => update({ branchName: event.target.value })}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Name the branch automatically"
            title="Name the branch automatically"
            onClick={() => update({ branchName: null })}
          >
            <X />
          </Button>
        </span>
      )}
      {branchTaken && (
        <p id={branchError} role="alert" className="col-start-2 text-2xs text-destructive">
          There's already a branch {draft.branchName}.
        </p>
      )}
    </div>
  );
}

function CreateMore({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-muted-foreground">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        onClick={() => onChange(!on)}
        className="relative h-4 w-7 shrink-0 rounded-full bg-input outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring aria-checked:bg-primary"
      >
        <span
          className={cn(
            "absolute top-0.5 left-0.5 size-3 rounded-full bg-background transition-transform",
            on && "translate-x-3",
          )}
        />
      </button>
      Create more
    </label>
  );
}
