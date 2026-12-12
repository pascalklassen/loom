// The Changes panel (plan step 8.9, Alt G): what the next commit takes and
// what it doesn't yet. Conflicted files are listed first, on their own; then
// the staged files and the unstaged ones, each with its added and removed
// lines. A row's button opens the file's diff in a preview tab (a double-click
// keeps it); its plus or minus stages or unstages the whole file, and each
// list moves everything at once.
//
// Plan step 8.11 adds the Workspace's actions on top (Land, Close, the
// Check), Compare with base beside the branch, the branch's recent commits
// under the lists, and the commit box at the foot.

import type { DiffSide, GitFile, GitStatus, Workspace } from "@loom/contract";
import { workspaceActions } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { GitCompareArrows, Minus, Plus } from "lucide-react";
import { useId, type ReactNode } from "react";
import { useWorkspaceSession } from "../chats/sessions-query.ts";
import { tabParams } from "../workbench/panel-kinds.ts";
import { useActiveTab, useWorkbenchPlace } from "../workbench/place.ts";
import { useTabOpener } from "../workbench/tab-opener.ts";
import { withheldWords } from "../workspaces/withheld.ts";
import { WorkspaceActions } from "../workspaces/workspace-actions.tsx";
import { useWorkspace, useWorkspaceStream } from "../workspaces/workspaces-query.ts";
import { CommitBox } from "./commit-box.tsx";
import { diffKey, useDiffView } from "./diff-view-store.ts";
import { GitStatusBadge, LineCounts } from "./git-badge.tsx";
import { gitBadgeOf, useGitStatus, useStaging, type StageRequest } from "./git-query.ts";
import { RecentCommits } from "./recent-commits.tsx";

export function ChangesPanel() {
  const { workspaceId } = useWorkbenchPlace();
  const workspace = useWorkspace(workspaceId ?? "");
  return (
    // No landmark of its own: dockview's group region already carries the panel's title.
    <div className="flex h-full min-h-0 flex-col bg-sidebar text-sidebar-foreground">
      {!workspaceId ? (
        <Note>Changes are a Workspace's. Choose a Workspace to see what it changed.</Note>
      ) : !workspace ? (
        <Note busy>Loading the Workspace…</Note>
      ) : (
        <WorkspaceGit key={workspace.id} workspace={workspace} />
      )}
    </div>
  );
}

/** The Workspace's branch, its actions, and its changes once its Worktree is ready. */
function WorkspaceGit({ workspace }: { workspace: Workspace }) {
  // The running Check's output comes with the Workspace's stream.
  const snapshot = useWorkspaceStream(workspace.id);
  const session = useWorkspaceSession(workspace);
  const openTab = useTabOpener();
  // Its changes can be read once its Worktree is ready, as the lifecycle says.
  const ready = workspaceActions(workspace).changes.allowed;
  const base = workspace.worktree?.baseBranch ?? "the base branch";
  return (
    <>
      <div className="flex h-8 shrink-0 items-center gap-2 pr-2 pl-4">
        <h2 className="min-w-0 flex-1 truncate font-mono text-2xs text-muted-foreground">
          {workspace.worktree?.branch ?? workspace.title}
        </h2>
        {ready && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Compare with ${base}`}
            title={`Compare with ${base}`}
            onClick={() => openTab({ kind: "compare" })}
          >
            <GitCompareArrows />
          </Button>
        )}
      </div>
      <WorkspaceActions
        workspace={workspace}
        session={session}
        checkOutput={snapshot?.output.check ?? ""}
      />
      {ready ? (
        <WorkspaceChanges workspace={workspace} />
      ) : workspace.state !== "closed" && workspace.state !== "failed" ? (
        <Note>Changes show once the Workspace's Worktree is ready.</Note>
      ) : null}
    </>
  );
}

function WorkspaceChanges({ workspace }: { workspace: Workspace }) {
  const status = useGitStatus(workspace.id);
  const staging = useStaging(workspace.id);
  const canStage = workspaceActions(workspace).stage;
  const stage = (request: StageRequest) => staging.mutate(request);
  const busy = staging.isPending || !canStage.allowed;
  const whyId = useId();
  const why = canStage.allowed ? undefined : whyId;

  return (
    <>
      {!canStage.allowed && (
        <p id={whyId} className="px-4 pb-2 text-2xs text-muted-foreground">
          {withheldWords("Staging", canStage.reason)}
        </p>
      )}
      {staging.isError && (
        <p role="alert" className="px-4 pb-2 text-row text-destructive">
          Couldn't change what is staged. {staging.error.message}
        </p>
      )}
      {/* Focusable, so the keyboard can scroll it when a short panel holds only a note. */}
      <div
        tabIndex={0}
        className="min-h-0 flex-1 overflow-auto pb-2 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        {status.isPending ? (
          <Note busy>Reading the changes…</Note>
        ) : status.isError ? (
          <Note>The changes couldn't be read. {status.error.message}</Note>
        ) : isClean(status.data) ? (
          <Note>No changes: the Worktree matches its last commit.</Note>
        ) : (
          <>
            <Section
              title="Conflicts"
              files={status.data.conflicted}
              side="unstaged"
              status={status.data}
              workspaceId={workspace.id}
              rowAction={(file) => ({
                label: `Mark ${file.path} resolved`,
                icon: <Plus />,
                run: () => stage({ action: "stage", path: file.path }),
              })}
              busy={busy}
              why={why}
            />
            <Section
              title="Staged"
              files={status.data.staged}
              side="staged"
              status={status.data}
              workspaceId={workspace.id}
              all={{ label: "Unstage all", run: () => stage({ action: "unstageAll" }) }}
              rowAction={(file) => ({
                label: `Unstage ${file.path}`,
                icon: <Minus />,
                run: () => stage({ action: "unstage", path: file.path }),
              })}
              busy={busy}
              why={why}
            />
            <Section
              title="Changes"
              files={status.data.unstaged}
              side="unstaged"
              status={status.data}
              workspaceId={workspace.id}
              all={{ label: "Stage all", run: () => stage({ action: "stageAll" }) }}
              rowAction={(file) => ({
                label: `Stage ${file.path}`,
                icon: <Plus />,
                run: () => stage({ action: "stage", path: file.path }),
              })}
              busy={busy}
              why={why}
            />
          </>
        )}
        <RecentCommits workspace={workspace} />
      </div>
      {status.data && <CommitBox workspace={workspace} status={status.data} />}
    </>
  );
}

interface RowAction {
  label: string;
  icon: ReactNode;
  run(): void;
}

function Section({
  title,
  files,
  side,
  status,
  workspaceId,
  all,
  rowAction,
  busy,
  why,
}: {
  title: string;
  files: readonly GitFile[];
  side: DiffSide;
  status: GitStatus;
  workspaceId: string;
  all?: { label: string; run(): void };
  rowAction(file: GitFile): RowAction;
  busy: boolean;
  /** The id of the words saying why staging is withheld, when it is. */
  why: string | undefined;
}) {
  if (files.length === 0) return null;
  const id = `changes-${title.toLowerCase()}`;
  return (
    // Not a landmark: the group's region is already called Changes.
    <div className="pt-1">
      <div className="flex h-7 items-center gap-2 pr-2 pl-4">
        <h3
          id={id}
          className="flex-1 text-2xs font-semibold tracking-wide text-muted-foreground uppercase"
        >
          {title} <span className="font-normal">{files.length}</span>
        </h3>
        {all && (
          <Button
            variant="ghost"
            size="xs"
            disabled={busy}
            aria-describedby={why}
            onClick={all.run}
          >
            {all.label}
          </Button>
        )}
      </div>
      <ul aria-labelledby={id}>
        {files.map((file) => (
          <ChangeRow
            key={file.path}
            file={file}
            side={side}
            badge={gitBadgeOf(status, file.path)}
            workspaceId={workspaceId}
            action={rowAction(file)}
            busy={busy}
            why={why}
          />
        ))}
      </ul>
    </div>
  );
}

function ChangeRow({
  file,
  side,
  badge,
  workspaceId,
  action,
  busy,
  why,
}: {
  file: GitFile;
  side: DiffSide;
  badge: ReturnType<typeof gitBadgeOf>;
  workspaceId: string;
  action: RowAction;
  busy: boolean;
  why: string | undefined;
}) {
  const openTab = useTabOpener();
  const setSide = useDiffView((state) => state.setSide);
  const shownSide = useDiffView((state) => state.sides[diffKey(workspaceId, file.path)]);
  const activeTab = useActiveTab();
  const active = activeTab ? tabParams(activeTab) : undefined;
  const current =
    active?.kind === "diff" && active.path === file.path && (shownSide ?? side) === side;
  const slash = file.path.lastIndexOf("/");
  const name = file.path.slice(slash + 1);
  const folder = slash === -1 ? "" : file.path.slice(0, slash);

  const open = (preview: boolean) => {
    setSide(workspaceId, file.path, side);
    openTab({ kind: "diff", path: file.path, ...(preview ? { preview: true } : {}) });
  };

  return (
    <li
      className={cn(
        "group flex h-7 items-center gap-1 pr-2 hover:bg-sidebar-accent",
        current && "bg-sidebar-accent",
      )}
    >
      <button
        type="button"
        aria-current={current || undefined}
        className="flex h-full min-w-0 flex-1 items-center gap-2 pl-4 text-left text-row outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-inset"
        onClick={() => open(true)}
        onDoubleClick={() => open(false)}
      >
        {/* The name reads first (and finds the row); the letter shows first. */}
        <span className={cn("truncate", file.status === "deleted" && "line-through")}>{name}</span>
        {folder && (
          <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground">{folder}</span>
        )}
        <span className="sr-only">{statusWords(file)}</span>
        {badge && (
          <span aria-hidden className="order-first flex w-3 justify-center">
            <GitStatusBadge badge={badge} />
          </span>
        )}
        <span className="flex-1" />
        {file.binary ? (
          <span className="shrink-0 text-2xs text-muted-foreground">binary</span>
        ) : file.status !== "conflicted" ? (
          <LineCounts additions={file.additions} deletions={file.deletions} />
        ) : null}
      </button>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={action.label}
        title={action.label}
        disabled={busy}
        aria-describedby={why}
        onClick={action.run}
      >
        {action.icon}
      </Button>
    </li>
  );
}

/** What changed, in words: the letter and the line-through only show it. */
function statusWords(file: GitFile): string {
  return file.oldPath ? `renamed from ${file.oldPath}` : file.status;
}

function isClean(status: GitStatus): boolean {
  return status.staged.length + status.unstaged.length + status.conflicted.length === 0;
}

function Note({ children, busy }: { children: ReactNode; busy?: boolean }) {
  return (
    <p aria-busy={busy || undefined} className="p-4 text-row text-muted-foreground">
      {children}
    </p>
  );
}
