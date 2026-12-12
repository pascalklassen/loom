// The status bar (Relay): on the left the checkout's branch, how many files
// its Workspace changed and how its latest Check went; on the right the open
// file's editor (where the cursor is, the indentation, the encoding and the
// language) and the server's health.

import { workspaceActions, type CommandRun } from "@loom/contract";
import { cn } from "@loom/ui/lib/class-names";
import { GitBranch, LoaderCircle } from "lucide-react";
import { useEditorStatus } from "../code/editor-status.ts";
import { checkoutOf, fileModelPath } from "../files/files-query.ts";
import { useGitStatus } from "../git/git-query.ts";
import { useProjects } from "../projects/projects-query.ts";
import { useWorkspace } from "../workspaces/workspaces-query.ts";
import { editsFile, tabParams } from "./panel-kinds.ts";
import { useActiveTab, type WorkbenchPlace } from "./place.ts";
import { ServerStatus } from "./server-status.tsx";

export function StatusBar({ place }: { place: WorkbenchPlace }) {
  const branch = useBranch(place);
  return (
    <footer
      aria-label="Status"
      className="flex h-6 shrink-0 items-center gap-4 border-t bg-chrome px-3 text-xs text-chrome-foreground"
    >
      {branch && (
        <span className="flex min-w-0 items-center gap-1.5" data-testid="branch">
          <GitBranch aria-hidden className="size-3.5 shrink-0" />
          <span className="sr-only">Branch</span>
          <span className="truncate font-mono">{branch}</span>
        </span>
      )}
      {place.workspaceId && <WorkspaceStatus workspaceId={place.workspaceId} />}
      <span className="ml-auto flex items-center gap-4">
        <EditorStatusItems place={place} />
        <ServerStatus />
      </span>
    </footer>
  );
}

/** A Workspace's changed files and its latest Check. */
function WorkspaceStatus({ workspaceId }: { workspaceId: string }) {
  const workspace = useWorkspace(workspaceId);
  const readable = workspace !== undefined && workspaceActions(workspace).changes.allowed;
  const status = useGitStatus(readable ? workspaceId : null);
  // A file both staged and changed again counts once.
  const changed = status.data
    ? new Set(
        [...status.data.staged, ...status.data.unstaged, ...status.data.conflicted].map(
          (file) => file.path,
        ),
      ).size
    : undefined;
  return (
    <>
      {changed !== undefined && (
        <span data-testid="changes">
          {changed === 0 ? "No changes" : changed === 1 ? "1 change" : `${changed} changes`}
        </span>
      )}
      {workspace?.check && <CheckStatus check={workspace.check} />}
    </>
  );
}

const checkWords: Record<CommandRun["state"], string> = {
  running: "Check running",
  passed: "Check passed",
  failed: "Check failed",
  stopped: "Check stopped",
};

function CheckStatus({ check }: { check: CommandRun }) {
  return (
    <span className="flex items-center gap-1.5" data-testid="check">
      {check.state === "running" ? (
        <LoaderCircle aria-hidden className="size-3 animate-spin" />
      ) : (
        <span
          aria-hidden
          className={cn(
            "size-1.5 rounded-full",
            check.state === "passed"
              ? "bg-ok"
              : check.state === "failed"
                ? "bg-destructive"
                : "bg-muted-foreground",
          )}
        />
      )}
      {checkWords[check.state]}
    </span>
  );
}

/** The active file tab's editor: cursor, indentation, encoding, language. */
function EditorStatusItems({ place }: { place: WorkbenchPlace }) {
  const tab = useActiveTab();
  const params = tab ? tabParams(tab) : undefined;
  const checkout = checkoutOf(place);
  const key =
    checkout && params?.path && editsFile(params.kind)
      ? fileModelPath(checkout, params.path)
      : null;
  const status = useEditorStatus(key);
  if (!status) return null;
  return (
    <span className="flex items-center gap-4" data-testid="editor-status">
      <span>
        Ln {status.line}, Col {status.column}
        {status.selected > 0 && ` (${status.selected} selected)`}
      </span>
      <span>{status.indentation}</span>
      <span>{status.encoding}</span>
      <span>{status.language}</span>
    </span>
  );
}

/** A Workspace's branch, or the base branch of a Project's main checkout. */
function useBranch(place: WorkbenchPlace): string | undefined {
  const workspace = useWorkspace(place.workspaceId ?? "");
  const project = useProjects()?.find((candidate) => candidate.id === place.projectId);
  if (place.workspaceId) return workspace?.worktree?.branch;
  return project?.baseBranch;
}
