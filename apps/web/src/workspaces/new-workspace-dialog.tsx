// New Workspace (docs/adr/0002-new-workspace-from-a-source.md): two panes. On
// the left, what it is made from (CreateFrom); on the right, the Workspace to
// be: its Project, what was picked, its name, its branch, an optional first
// message with how its agent works, and whether setup runs. Without a first
// message no agent starts, and the Workspace opens for the person to work in.
// Ctrl+Enter creates from anywhere in it; what is filled in stays per Project
// until a Create succeeds.

import {
  applyListDelta,
  branchNameFor,
  freeBranchName,
  workspaceTitle,
  type PermissionMode,
  type Workspace,
} from "@loom/contract";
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
import { Switch } from "@loom/ui/components/switch";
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
import { Code, CodeSpans } from "../code/code-spans.tsx";
import { ariaShortcut, formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { ProjectMark } from "../projects/project-mark.tsx";
import { useProjects } from "../projects/projects-query.ts";
import { orpc } from "../rpc/client.ts";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import { CreateFrom, useBaseBranches } from "./create-from.tsx";
import {
  bringsItsBranch,
  isPullRequest,
  pickedBranch,
  pickedMessage,
  pickedName,
  useNewWorkspaceDraft,
  useNewWorkspaceStore,
  type NewWorkspaceDraft,
  type Picked,
} from "./new-workspace-store.ts";
import { workspacesQuery } from "./workspaces-query.ts";

const noChips: ContextChip[] = [];

/** The models offered for the first Session, by the agent's own aliases; null is the agent's default. */
const models: readonly { value: string | null; label: string }[] = [
  { value: null, label: "Default model" },
  { value: "opus", label: "Opus" },
  { value: "sonnet", label: "Sonnet" },
  { value: "haiku", label: "Haiku" },
];

const permissionModes: readonly { value: PermissionMode; label: string }[] = [
  { value: "ask", label: "Ask first" },
  { value: "accept-edits", label: "Accept edits" },
  { value: "auto", label: "Auto" },
  { value: "full-access", label: "Full access" },
  { value: "own", label: "Agent's settings" },
];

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
  const watch = useNewWorkspaceStore((state) => state.watch);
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
  const bases = useBaseBranches(projectId);
  const taken = useMemo(() => new Set(bases?.branches.map((branch) => branch.name) ?? []), [bases]);

  const [more, setMore] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const picked = draft.picked;
  const message = contextMessage(chips, words);
  const title = workspaceTitle({
    name: draft.name,
    ...(picked?.kind === "source" ? { source: picked.source } : {}),
    ...(picked?.kind === "branch" ? { branch: picked.name } : {}),
    text: words,
  });
  const branchTaken = draft.branchName !== null && taken.has(draft.branchName);
  const canCreate = title !== "" && !branchTaken && draft.branchName !== "";
  const prefix = bases?.prefix ?? null;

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
      watch(workspace.id);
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
    create.mutate({
      projectId,
      ...(draft.name.trim() ? { name: draft.name.trim() } : {}),
      ...(message.text ? { text: message.text } : {}),
      ...(message.images.length > 0 ? { images: message.images } : {}),
      ...(picked?.kind === "source" ? { source: picked.source } : {}),
      ...(picked?.kind === "branch" ? { branch: picked.name } : {}),
      ...(draft.baseBranch && !isPullRequest(picked) ? { baseBranch: draft.baseBranch } : {}),
      // A new branch is made only without a branch or a PR picked.
      ...(draft.branchName && !bringsItsBranch(picked) ? { branchName: draft.branchName } : {}),
      runSetup: draft.runSetup,
      permissionMode: draft.permissionMode,
      ...(draft.model ? { model: draft.model } : {}),
    });
  };

  const pick = (next: Picked) => {
    update({ picked: next, query: "", name: pickedName(next), branchName: null });
    const written = pickedMessage(next);
    if (written && !words.trim()) setWords(composerKey, written);
    messageRef.current?.focus();
  };
  // A name or a first message the person typed after picking stays; what the pick wrote goes with it.
  const unpick = () => {
    update({
      picked: null,
      ...(picked && draft.name === pickedName(picked) ? { name: "" } : {}),
    });
    if (picked && words === pickedMessage(picked)) setWords(composerKey, "");
  };

  const platform = detectPlatform();
  const createChord = formatChord("Mod+Enter", platform);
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
          onUnpick={unpick}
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
              size="icon-thumb"
              aria-label="Add a Project"
              title="Add a Project"
              onClick={onAddProject}
            >
              <FolderPlus />
            </Button>
          </div>

          <PickedRow picked={picked} onClear={unpick} />

          <Fields
            draft={draft}
            update={update}
            branch={title ? freeBranchName(prefix, title, taken) : null}
            wanted={title ? branchNameFor(prefix, title) : null}
            branchTaken={branchTaken}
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
            <div className="flex items-center gap-1">
              <AttachFiles composerKey={composerKey} />
              <Choice
                label="Model"
                options={models}
                value={draft.model}
                onChange={(model) => update({ model })}
              />
              <Choice
                label="Permissions"
                options={permissionModes}
                value={draft.permissionMode}
                onChange={(permissionMode) => update({ permissionMode })}
              />
            </div>
          </div>

          {project?.setupCommand && (
            <label className="flex items-center gap-2 pointer-coarse:min-h-11">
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

      {/* On a phone it stays in view while the panes scroll under it. */}
      {/* "Create more" at the start and Create at the end, at every width, so an error between them moves neither. */}
      <DialogFooter className="flex-row items-center justify-between sm:justify-between max-md:sticky max-md:bottom-0">
        <label className="flex items-center gap-2 text-muted-foreground">
          <Switch checked={more} onCheckedChange={setMore} />
          Create more
        </label>
        {create.isError && (
          <p role="alert" className="min-w-0 flex-1 text-destructive">
            Couldn't create the Workspace: <CodeSpans text={asSentence(create.error.message)} />
          </p>
        )}
        <Button
          type="submit"
          disabled={!canCreate || create.isPending}
          aria-keyshortcuts={ariaShortcut("Mod+Enter", platform)}
        >
          {/* The spinner comes in over the label, in the room the label keeps, so Create keeps its width. */}
          <span className="grid place-items-center">
            <span className={cn("col-start-1 row-start-1", spinner && "opacity-0")}>Create</span>
            {spinner && (
              <LoaderCircle aria-hidden className="col-start-1 row-start-1 animate-spin" />
            )}
          </span>
          {/* No keys to press it with on a touch screen or a phone; the button says its shortcut itself. */}
          <Kbd aria-hidden className="max-md:hidden pointer-coarse:hidden">
            {createChord}
          </Kbd>
        </Button>
      </DialogFooter>
    </form>
  );
}

/** `text` ending as a sentence does: with a full stop, unless it has its own. */
function asSentence(text: string): string {
  const trimmed = text.trim();
  return /[.!?…]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/** One of a few choices, as a quiet menu under the first message. */
function Choice<T extends string | null>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const current = options.find((option) => option.value === value) ?? options[0]!;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="xs" aria-label={`${label}: ${current.label}`}>
          {current.label}
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {options.map((option) => (
          <DropdownMenuItem key={option.label} onSelect={() => onChange(option.value)}>
            {option.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** What the Workspace is made from: an issue, a PR or a branch, removable. */
function PickedRow({ picked, onClear }: { picked: Picked | null; onClear: () => void }) {
  if (!picked) return null;
  const Icon =
    picked.kind === "branch" ? GitBranch : isPullRequest(picked) ? GitPullRequest : CircleDot;
  const label =
    picked.kind === "branch" ? picked.name : `#${picked.source.number} ${picked.source.title}`;
  return (
    <div className="flex flex-col gap-1">
      <span className="text-muted-foreground">From</span>
      {/* A chip, on the accent fill the composer's context chips have too. */}
      <span className="inline-flex max-w-full items-center gap-1.5 self-start rounded-md bg-accent pl-2 text-accent-foreground">
        <Icon aria-hidden className="size-3.5 shrink-0" />
        <span className={cn("truncate", picked.kind === "branch" && "font-mono")}>{label}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs-thumb"
          aria-label={`Remove ${label}`}
          onClick={onClear}
        >
          <X />
        </Button>
      </span>
    </div>
  );
}

/** The Workspace's name, and the branch it will have, which the person may name exactly. */
function Fields({
  draft,
  update,
  branch,
  wanted,
  branchTaken,
}: {
  draft: NewWorkspaceDraft;
  update: (patch: Partial<NewWorkspaceDraft>) => void;
  /** The branch Loom will make, `-2` and all; null without a title. */
  branch: string | null;
  /** The branch Loom would make were its name free; null without a title. */
  wanted: string | null;
  branchTaken: boolean;
}) {
  const nameId = useId();
  const branchId = useId();
  const branchError = useId();
  const picked = draft.picked;
  const ownBranch = pickedBranch(picked);
  // A PR whose head branch isn't known yet is described instead.
  const prOfUnknownBranch = isPullRequest(picked) && ownBranch === null;
  // Only a branch Loom makes is renumbered: not one a pick brings.
  const renumbered = draft.branchName === null && !bringsItsBranch(picked) && branch !== wanted;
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
      ) : prOfUnknownBranch ? (
        <span id={branchId} className="truncate text-2xs text-muted-foreground">
          The PR's own branch
        </span>
      ) : draft.branchName === null ? (
        <span className="flex min-w-0 items-center gap-1">
          <span
            id={branchId}
            className={cn("truncate text-2xs text-muted-foreground", branch && "font-mono")}
          >
            {branch ?? "Named after the Workspace"}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs-thumb"
            aria-label="Name the branch"
            title="Name the branch"
            onClick={() => update({ branchName: branch ?? "" })}
          >
            <Pencil />
          </Button>
        </span>
      ) : (
        <span className="flex min-w-0 items-center gap-1">
          <Input
            id={branchId}
            variant="branch"
            autoFocus
            value={draft.branchName}
            aria-invalid={branchTaken || undefined}
            aria-describedby={branchTaken ? branchError : undefined}
            onChange={(event) => update({ branchName: event.target.value })}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-xs-thumb"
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
          There's already a branch <Code>{draft.branchName}</Code>.
        </p>
      )}
      {renumbered && wanted && branch && (
        <p className="col-start-2 text-2xs text-muted-foreground">
          <Code>{wanted}</Code> is taken, so this one ends in{" "}
          <Code>{branch.slice(wanted.length)}</Code>.
        </p>
      )}
    </div>
  );
}
