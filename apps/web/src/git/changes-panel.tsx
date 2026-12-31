// Changes, in Code's right sidebar (Alt G): what the next commit takes and what it doesn't
// yet. Conflicted files are listed first, on their own; then the staged files
// and the unstaged ones, each with its added and removed lines. A row's button
// opens the file's diff in a preview tab (a double-click keeps it); its plus or
// minus stages or unstages the whole file, and each list moves everything at
// once.
//
// The branch's recent commits sit under the lists, and the commit box at the
// foot.

import type { DiffSide, GitFile, GitStatus, Workspace } from "@loom/contract";
import { workspaceActions } from "@loom/contract";
import { t } from "@loom/language";
import { GlidingItems } from "@loom/ui/components/gliding";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { Minus, Plus } from "lucide-react";
import { useId, type ReactNode } from "react";
import { withReason } from "../failure.ts";
import { FolderPath } from "../files/folder-path.tsx";
import { tabParams } from "../workbench/panel-kinds.ts";
import { useActiveTab, useWorkbenchPlace } from "../workbench/place.ts";
import { useTabOpener } from "../workbench/tab-opener.ts";
import { withheldWords } from "../workspaces/withheld.ts";
import { useWorkspace } from "../workspaces/workspaces-query.ts";
import { CommitBox } from "./commit-box.tsx";
import { diffKey, useDiffView } from "./diff-view-store.ts";
import { GitStatusBadge, LineCounts } from "./git-badge.tsx";
import { gitBadgeOf, useGitStatus, useStaging, type StageRequest } from "./git-query.ts";
import { RecentCommits } from "./recent-commits.tsx";
import { Note } from "../shell/note.tsx";

export function ChangesPanel() {
  const { workspaceId } = useWorkbenchPlace();
  const workspace = useWorkspace(workspaceId ?? "");
  return (
    <div className="flex h-full min-h-0 flex-col">
      {!workspaceId ? (
        <Note>{t("git.choose")}</Note>
      ) : !workspace ? (
        <Note busy>{t("git.loadingWorkspace")}</Note>
      ) : (
        <WorkspaceGit key={workspace.id} workspace={workspace} />
      )}
    </div>
  );
}

/** The Workspace's branch, and its changes once its Worktree is ready. */
function WorkspaceGit({ workspace }: { workspace: Workspace }) {
  // Its changes can be read once its Worktree is ready, as the lifecycle says.
  const ready = workspaceActions(workspace).changes.allowed;
  return (
    <>
      <div className="flex min-h-8 shrink-0 items-center px-4">
        <h2 className="min-w-0 truncate font-mono text-2xs text-muted-foreground">
          {workspace.worktree?.branch ?? workspace.title}
        </h2>
      </div>
      {ready ? (
        <WorkspaceChanges workspace={workspace} />
      ) : (
        <Note>
          {workspace.state === "closed"
            ? t("git.closed")
            : workspace.state === "failed"
              ? t("git.neverStarted")
              : t("git.notReady")}
        </Note>
      )}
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
          {withheldWords("staging", canStage.reason)}
        </p>
      )}
      {staging.isError && (
        <p role="alert" className="px-4 pb-2 text-row text-destructive">
          {withReason(t("git.stagingFailed"), staging.error)}
        </p>
      )}
      {/* Focusable, so the keyboard can scroll it when a short panel holds only a note. */}
      <div
        tabIndex={0}
        className="min-h-0 flex-1 scroll-room-0 overflow-auto pb-2 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        {status.isPending ? (
          <Note busy>{t("git.reading")}</Note>
        ) : status.isError ? (
          <Note>{withReason(t("git.readFailed"), status.error)}</Note>
        ) : isClean(status.data) ? (
          <Note>{t("git.clean")}</Note>
        ) : (
          <>
            <Section
              of="conflicts"
              files={status.data.conflicted}
              side="unstaged"
              status={status.data}
              workspaceId={workspace.id}
              rowAction={(file) => ({
                label: t("git.markFileResolved", { path: file.path }),
                icon: <Plus />,
                run: () => stage({ action: "stage", path: file.path }),
              })}
              busy={busy}
              why={why}
            />
            <Section
              of="staged"
              files={status.data.staged}
              side="staged"
              status={status.data}
              workspaceId={workspace.id}
              all={{ label: t("git.unstageAll"), run: () => stage({ action: "unstageAll" }) }}
              rowAction={(file) => ({
                label: t("git.unstageFile", { path: file.path }),
                icon: <Minus />,
                run: () => stage({ action: "unstage", path: file.path }),
              })}
              busy={busy}
              why={why}
            />
            <Section
              of="changes"
              files={status.data.unstaged}
              side="unstaged"
              status={status.data}
              workspaceId={workspace.id}
              all={{ label: t("git.stageAll"), run: () => stage({ action: "stageAll" }) }}
              rowAction={(file) => ({
                label: t("git.stageFile", { path: file.path }),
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
  of,
  files,
  side,
  status,
  workspaceId,
  all,
  rowAction,
  busy,
  why,
}: {
  of: "conflicts" | "staged" | "changes";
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
  const id = `changes-${of}`;
  return (
    // Not a landmark: the right sidebar's region holds it.
    <div className="pt-1">
      <div className="flex min-h-7 items-center gap-2 pr-2 pl-4">
        <h3 id={id} className="flex-1 text-2xs font-medium text-muted-foreground">
          {t(`git.${of}`)} <span className="font-normal tabular-nums">{files.length}</span>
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
      <GlidingItems>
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
      </GlidingItems>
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
        "group mx-2 flex h-row items-center gap-1 rounded-lg pr-1",
        current ? "chosen-row" : "hover:bg-accent",
      )}
    >
      <button
        type="button"
        aria-current={current || undefined}
        className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left text-row outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        onClick={() => open(true)}
        onDoubleClick={() => open(false)}
      >
        {/* The name reads first (and finds the row); the letter shows first. */}
        <span className={cn("truncate", file.status === "deleted" && "line-through")}>{name}</span>
        {folder && <FolderPath path={folder} className="min-w-0 flex-1 text-2xs" />}
        <span className="sr-only">{statusWords(file)}</span>
        {badge && (
          <span aria-hidden className="order-first flex w-3 justify-center">
            <GitStatusBadge badge={badge} />
          </span>
        )}
        {!folder && <span className="flex-1" />}
        {file.binary ? (
          <span className="shrink-0 text-2xs text-muted-foreground">{t("git.binary")}</span>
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
  return file.oldPath
    ? t("git.renamedFrom", { path: file.oldPath })
    : t(`git.status.${file.status}`);
}

function isClean(status: GitStatus): boolean {
  return status.staged.length + status.unstaged.length + status.conflicted.length === 0;
}
