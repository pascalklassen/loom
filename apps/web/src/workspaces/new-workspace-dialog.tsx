// New Workspace (docs/adr/0002-new-workspace-from-a-source.md): two panes. On
// the left, what it is made from (CreateFrom); on the right, the Workspace to
// be: its Project, what was picked, its name, its branch, an optional first
// message with how its agent works, and whether setup runs. Without a first
// message no agent starts, and the Workspace opens for the person to work in.
// Opened from a Page all of it is filled in, and Enter creates it. In a Project
// without a repository the left pane asks for the Project first.
// Ctrl+Enter creates from anywhere in it; what is filled in stays per Project
// until a Create. As in a chat's message box, what comes after that is the next
// one's, and a Create that fails gives back what it took.

import {
  branchNameFor,
  freeBranchName,
  hasRepository,
  openWorkspaceFrom,
  pageTitle,
  workspaceTitle,
  type Page,
  type Project,
  type Workspace,
  type WorkspaceSource,
} from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { Checkbox } from "@loom/ui/components/checkbox";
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
import { MessageBox, MessageBoxBar } from "@loom/ui/components/message-box";
import { toast } from "@loom/ui/components/sonner";
import { Switch } from "@loom/ui/components/switch";
import { cn } from "@loom/ui/lib/class-names";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  ChevronDown,
  CircleDot,
  FolderGit2,
  FolderPlus,
  GitBranch,
  GitPullRequest,
  LoaderCircle,
  Pencil,
  X,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AgentChoice } from "../chats/agent-choice.tsx";
import { AttachFiles, ChipList, OpensOthers } from "../chats/composer.tsx";
import {
  firstChatKey,
  isWritten,
  newWorkspaceChatKey,
  newWorkspaceComposerKey,
  useComposerStore,
} from "../chats/composer-store.ts";
import { contextMessage, type ContextChip, type PlacedMention } from "../chats/context-chips.ts";
import { useAddFiles, useOnceThere } from "../chats/message-files.ts";
import { MessageField } from "../chats/message-field.tsx";
import { Code, CodeSpans } from "../code/code-spans.tsx";
import { ariaShortcut, formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { PageIcon } from "../pages/page-icon.tsx";
import { usePages } from "../pages/pages-query.ts";
import { ProjectMark } from "../projects/project-mark.tsx";
import { useProjects } from "../projects/projects-query.ts";
import { addMade } from "../live/live-query.ts";
import { orpc } from "../rpc/client.ts";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import { CreateFrom, useBaseBranches } from "./create-from.tsx";
import { fillInPick, takePageAlong } from "./filling-in.ts";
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
import { refusalOf } from "./workspace-refusal.ts";
import { workspacesQuery } from "./workspaces-query.ts";

const noChips: ContextChip[] = [];
const noMentions: readonly PlacedMention[] = [];

export function NewWorkspaceDialog({
  projectId,
  onProjectChange,
  onClose,
  onAddProject,
  onAddRepository,
}: {
  /** The Project it opens in, which may have no repository; null while it is closed. */
  projectId: string | null;
  onProjectChange: (projectId: string) => void;
  onClose: () => void;
  /** Opens New Project. */
  onAddProject: () => void;
  /** Opens "Add a repository…" for this Project. */
  onAddRepository: (projectId: string) => void;
}) {
  return (
    <Dialog open={projectId !== null} onOpenChange={(open) => open || onClose()}>
      <DialogContent
        onEscapeKeyDown={(event) => {
          // It shuts the list that "@" opened first.
          if (document.querySelector("[data-slot=mention-list]")) event.preventDefault();
        }}
        // On a phone it is as high as the screen: what is left over goes between the panes and the footer.
        className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-3xl max-md:h-svh max-md:max-h-svh max-md:max-w-none max-md:grid-rows-[auto_1fr_auto]"
      >
        {projectId && (
          <NewWorkspaceForm
            key={projectId}
            projectId={projectId}
            onProjectChange={onProjectChange}
            onClose={onClose}
            onAddProject={onAddProject}
            onAddRepository={onAddRepository}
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
  onAddRepository,
}: {
  projectId: string;
  onProjectChange: (projectId: string) => void;
  onClose: () => void;
  onAddProject: () => void;
  onAddRepository: (projectId: string) => void;
}) {
  const draft = useNewWorkspaceDraft(projectId);
  const updateDraft = useNewWorkspaceStore((state) => state.update);
  const update = (patch: Partial<NewWorkspaceDraft>) => updateDraft(projectId, patch);
  const composerKey = newWorkspaceComposerKey(projectId);
  const words = useComposerStore((state) => state.words[composerKey] ?? "");
  const mentions = useComposerStore((state) => state.mentions[composerKey] ?? noMentions);
  const chips = useComposerStore((state) => state.chips[composerKey] ?? noChips);
  const askForFocus = useComposerStore((state) => state.askForFocus);
  const setWords = useComposerStore((state) => state.setWords);

  const projects = useProjects() ?? [];
  const project = projects.find((each) => each.id === projectId);
  // A Workspace is a change in a repository: without one there is nothing to make it in.
  const withRepository = projects.filter(hasRepository);
  const isPlace = project === undefined || hasRepository(project);
  const workspaces = useQuery(workspacesQuery).data ?? [];
  const workspaceTitles = useMemo(
    () => new Map(workspaces.map((workspace) => [workspace.id, workspace.title])),
    [workspaces],
  );
  const projectNames = useMemo(
    () => new Map(projects.map((each) => [each.id, each.name])),
    [projects],
  );
  const bases = useBaseBranches(projectId, { enabled: isPlace });
  const taken = useMemo(() => new Set(bases?.branches.map((branch) => branch.name) ?? []), [bases]);

  const [more, setMore] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const goToMessage = () => askForFocus(composerKey);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const picked = draft.picked;
  const message = contextMessage(chips, words, mentions);
  const title = workspaceTitle({
    name: draft.name,
    ...(picked?.kind === "source" ? { source: picked.source } : {}),
    ...(picked?.kind === "page" ? { source: { title: pageTitle(picked.page) } } : {}),
    ...(picked?.kind === "branch" ? { branch: picked.name } : {}),
    text: words,
  });
  // Only one is open for a Page at a time, whoever started it, also while this is filled in.
  const holder =
    picked?.kind === "page" ? openWorkspaceFrom(workspaces, picked.page.id) : undefined;
  const branchTaken = draft.branchName !== null && taken.has(draft.branchName);
  const canCreate = isPlace && !holder && title !== "" && !branchTaken && draft.branchName !== "";
  // From a Page everything is there already, so Enter creates it.
  const [isFilledIn] = useState(canCreate && picked?.kind === "page");
  // On a phone the results would push all of it out of sight, down to the first message.
  const [isFolded, setFolded] = useState(isFilledIn);
  const prefix = bases?.prefix ?? null;
  // Which prefix it gets is known with the Project.
  const isBranchKnown = isPlace && title !== "";

  const open = (workspace: Pick<Workspace, "id" | "projectId">) =>
    void navigate({
      to: "/projects/$projectId/workspaces/$workspaceId",
      params: { projectId: workspace.projectId, workspaceId: workspace.id },
    });

  /** Another window was faster: what it made is in the list by now, or soon. */
  const openHolder = (source: WorkspaceSource | undefined) => {
    if (source?.kind !== "page") return;
    const known = queryClient.getQueryData(workspacesQuery.queryKey) ?? [];
    const other = openWorkspaceFrom(known, source.pageId);
    if (other) open(other);
  };

  const create = useMutation({
    ...orpc.workspace.create.mutationOptions(),
    onMutate: () => ({
      filledIn: useNewWorkspaceStore.getState().take(projectId),
      sent: useComposerStore.getState().take(composerKey),
    }),
    onSuccess: (workspace, _input, took) => {
      // The Workspace's page finds it in the list.
      addMade(queryClient, workspacesQuery, workspace);
      const { watch, created, drafts } = useNewWorkspaceStore.getState();
      watch(workspace.id);
      // Closed, or gone on to another Project: the person stays there.
      if (!formRef.current) return;
      if (more) {
        const isBegun = isWritten(composerKey) || drafts[projectId] !== took.filledIn.left;
        if (!isBegun) searchRef.current?.focus();
        return;
      }
      created(projectId, took.filledIn);
      const { handOn } = useComposerStore.getState();
      const chat = workspace.firstMessageWaits ? firstChatKey : newWorkspaceChatKey;
      handOn(composerKey, chat(workspace.id));
      onClose();
      open(workspace);
    },
    onError: (error, input, took) => {
      if (took) {
        useNewWorkspaceStore.getState().restore(projectId, took.filledIn);
        useComposerStore.getState().restore(composerKey, took.sent);
      }
      if (formRef.current) return;
      toast.error("Couldn't create the Workspace", {
        description: `${asSentence(error.message)} What you filled in is still in New Workspace.`,
        ...(refusalOf(error) === "page-has-workspace" && {
          action: { label: "Open Workspace", onClick: () => openHolder(input.source) },
        }),
      });
    },
  });

  const send = () =>
    create.mutate({
      projectId,
      ...(draft.name.trim() ? { name: draft.name.trim() } : {}),
      ...(message.text ? { text: message.text } : {}),
      ...(message.images.length > 0 ? { images: message.images } : {}),
      ...(message.attachments.length > 0 ? { attachments: message.attachments } : {}),
      ...(message.mentions ? { mentions: message.mentions } : {}),
      ...(message.passages ? { passages: message.passages } : {}),
      ...(picked?.kind === "source" ? { source: picked.source } : {}),
      ...(picked?.kind === "page"
        ? { source: { kind: "page" as const, pageId: picked.page.id } }
        : {}),
      ...(picked?.kind === "branch" ? { branch: picked.name } : {}),
      ...(draft.baseBranch && !isPullRequest(picked) ? { baseBranch: draft.baseBranch } : {}),
      // A new branch is made only without a branch or a PR picked.
      ...(draft.branchName && !bringsItsBranch(picked) ? { branchName: draft.branchName } : {}),
      runSetup: draft.runSetup,
      permissionMode: draft.permissionMode,
      ...(draft.model ? { model: draft.model } : {}),
    });
  const canSend = canCreate && !create.isPending;
  // It goes only from here, with all that is filled in: closed, it waits no longer.
  const onceThere = useOnceThere(composerKey, { to: null, canSend, send });
  useEffect(() => () => void useComposerStore.getState().notLater(composerKey), [composerKey]);
  const submit = () => {
    if (canSend) onceThere.send();
  };
  const addFiles = useAddFiles(composerKey, true);
  const waitsForFiles = onceThere.waitsFor !== null;
  const spinner = useAfter(create.isPending || waitsForFiles, spinnerAfterMs);

  const pick = (next: Picked) => {
    fillInPick(projectId, next);
    goToMessage();
  };
  // A name or a first message the person typed after picking stays; what the pick wrote goes with it.
  const unpick = () => {
    update({
      picked: null,
      ...(picked && draft.name === pickedName(picked) ? { name: "" } : {}),
    });
    setFolded(false);
    if (picked && words === pickedMessage(picked)) setWords(composerKey, "");
  };

  const changeProject = (other: string) => {
    if (other !== projectId) takePageAlong(projectId, other);
    onProjectChange(other);
  };

  const platform = detectPlatform();
  const createChord = formatChord("Mod+Enter", platform);
  return (
    <form
      ref={formRef}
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
          Its own Worktree and branch, made from a name, a Page, an issue, a PR or a branch. A first
          message is optional.
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-4 max-md:content-start md:grid-cols-2">
        {isPlace ? (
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
            workspaces={workspaces}
            workspaceTitles={workspaceTitles}
            onSwitchProject={(other) => {
              updateDraft(other, { query: draft.query, tab: draft.tab });
              onProjectChange(other);
            }}
            projectNames={projectNames}
            onNext={goToMessage}
            inputRef={searchRef}
            autoFocus={!isFilledIn}
            foldedOnPhone={isFolded}
            onUnfold={() => setFolded(false)}
          />
        ) : (
          <PickAProject
            without={project}
            projects={withRepository}
            onPick={changeProject}
            onAddRepository={() => onAddRepository(projectId)}
          />
        )}

        <div className="flex min-w-0 flex-col gap-3 md:border-l md:pl-4">
          <div className="flex items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  className="min-w-0 flex-1 justify-start"
                  aria-label={isPlace ? `Project: ${project?.name ?? ""}` : "Pick a Project"}
                >
                  {isPlace && project && <ProjectMark project={project} />}
                  <span className="flex-1 truncate text-left">
                    {isPlace ? project?.name : "Pick a Project"}
                  </span>
                  <ChevronDown />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {withRepository.map((each) => (
                  <DropdownMenuItem key={each.id} onSelect={() => changeProject(each.id)}>
                    <ProjectMark project={each} />
                    {each.name}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={onAddProject}>
                  <FolderPlus />
                  New Project…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="New Project"
              title="New Project"
              onClick={onAddProject}
            >
              <FolderPlus />
            </Button>
          </div>

          <PickedRow picked={picked} onClear={unpick} />

          {picked?.kind === "page" && holder && (
            <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <p className="min-w-0 flex-1 basis-48 wrap-anywhere">
                “{pageTitle(picked.page)}” already has an open Workspace.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  unpick();
                  onClose();
                  open(holder);
                }}
              >
                Open Workspace
              </Button>
            </div>
          )}

          <Fields
            draft={draft}
            update={update}
            branch={isBranchKnown ? freeBranchName(prefix, title, taken) : null}
            wanted={isBranchKnown ? branchNameFor(prefix, title) : null}
            branchTaken={branchTaken}
          />

          <MessageBox ref={box} className="relative">
            <ChipList
              composerKey={composerKey}
              chips={chips}
              onceThere={onceThere}
              className="px-3 pt-3"
            />
            <MessageField
              composerKey={composerKey}
              label="First message"
              placeholder="First message (optional). Without one, it opens for you to work in."
              checkout={{ projectId }}
              opensFiles
              frame={box}
              onWrite={onceThere.hold}
              onFiles={addFiles}
            />
            <OpensOthers mentions={message.mentions} projectId={projectId} />
            <MessageBoxBar>
              <AttachFiles composerKey={composerKey} />
              <AgentChoice choice={draft} onChange={update} />
            </MessageBoxBar>
          </MessageBox>

          {project?.setupCommand && (
            <Checkbox checked={draft.runSetup} onCheckedChange={(runSetup) => update({ runSetup })}>
              <span>
                Run setup{" "}
                <span className="font-mono text-2xs text-muted-foreground">
                  {project.setupCommand}
                </span>
              </span>
            </Checkbox>
          )}
        </div>
      </div>

      {/* On a phone it stays in view while the panes scroll under it. */}
      {/* "Create more" at the start and Create at the end, at every width, so an error between them moves neither. */}
      <DialogFooter className="flex-row items-center justify-between sm:justify-between max-md:sticky max-md:-bottom-4">
        <Switch checked={more} onCheckedChange={setMore}>
          <span className="text-muted-foreground">Create more</span>
        </Switch>
        {/* With a Workspace open from the Page, that is said beside it. */}
        {create.isError && !holder && (
          <p role="alert" className="min-w-0 flex-1 text-destructive">
            Couldn't create the Workspace: <CodeSpans text={asSentence(create.error.message)} />
          </p>
        )}
        <Button
          type="submit"
          autoFocus={isFilledIn}
          disabled={!canCreate || create.isPending || waitsForFiles}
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
          <Kbd aria-hidden className="max-md:hidden touch:hidden">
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

/**
 * In the left pane while the Project has no repository, as one whose Page starts a
 * change somewhere else: which Project that is, before anything can be made.
 */
function PickAProject({
  without,
  projects,
  onPick,
  onAddRepository,
}: {
  without: Project;
  projects: readonly Project[];
  onPick: (projectId: string) => void;
  onAddRepository: () => void;
}) {
  const note = useId();
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p id={note} className="text-muted-foreground wrap-anywhere">
        “{without.name}” has no repository.{" "}
        {projects.length > 0 ? "Pick the Project to change." : "No other Project has one yet."}
      </p>
      {projects.length > 0 ? (
        <ul aria-labelledby={note} className="flex flex-col">
          {projects.map((each, index) => (
            <li key={each.id}>
              <Button
                type="button"
                variant="ghost"
                className="w-full justify-start"
                autoFocus={index === 0}
                onClick={() => onPick(each.id)}
              >
                <ProjectMark project={each} />
                <span className="truncate">{each.name}</span>
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <Button
          type="button"
          variant="outline"
          className="self-start"
          autoFocus
          onClick={onAddRepository}
        >
          <FolderGit2 />
          Add a repository…
        </Button>
      )}
    </div>
  );
}

/** What the Workspace is made from: a Page, an issue, a PR or a branch, removable. */
function PickedRow({ picked, onClear }: { picked: Picked | null; onClear: () => void }) {
  const pages = usePages();
  if (!picked) return null;
  const { icon, label } = lookOf(picked, pages);
  return (
    <div className="flex flex-col gap-1">
      <span className="text-muted-foreground">From</span>
      {/* A chip, on the fill the composer's context chips have too. */}
      <span className="inline-flex max-w-full items-center gap-1.5 self-start rounded-md bg-chip pl-2 text-foreground [&>svg]:size-3.5 [&>svg]:shrink-0">
        {icon}
        <span className={cn("truncate", picked.kind === "branch" && "font-mono")}>{label}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`Remove ${label}`}
          onClick={onClear}
        >
          <X />
        </Button>
      </span>
    </div>
  );
}

function lookOf(picked: Picked, pages: readonly Page[] | undefined) {
  switch (picked.kind) {
    case "branch":
      return { icon: <GitBranch aria-hidden />, label: picked.name };
    case "page": {
      // As it is called now, wherever it was renamed.
      const page = pages?.find(({ id }) => id === picked.page.id) ?? picked.page;
      return { icon: <PageIcon icon={page.icon} />, label: pageTitle(page) };
    }
    case "source":
      return {
        icon: isPullRequest(picked) ? <GitPullRequest aria-hidden /> : <CircleDot aria-hidden />,
        label: `#${picked.source.number} ${picked.source.title}`,
      };
  }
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
  /** The branch Loom will make, `-2` and all; null without a title or a Project to make it in. */
  branch: string | null;
  /** The branch Loom would make were its name free; null when `branch` is. */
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
            size="icon-xs"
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
