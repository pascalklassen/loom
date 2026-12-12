// The Compare with base tab (plan step 8.11): a Workspace's whole change
// against the commit where its branch forked from the base branch, its
// commits and what isn't committed yet together. The files it changed are
// listed on the left; the chosen one's diff fills the rest.

import { workspaceActions, type ChangedFile, type Workspace } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { Columns2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ReviewDiff } from "../code/review-diff.tsx";
import { useWorkbenchPlace } from "../workbench/place.ts";
import { useWorkspace } from "../workspaces/workspaces-query.ts";
import { useDiffView } from "./diff-view-store.ts";
import { LineCounts } from "./git-badge.tsx";
import { useCompare, useCompareDiff } from "./git-query.ts";

export function CompareTab() {
  const { workspaceId } = useWorkbenchPlace();
  const workspace = useWorkspace(workspaceId ?? "");
  if (!workspaceId) {
    return <Note>Comparing is for a Workspace's branch. Choose a Workspace to compare it.</Note>;
  }
  if (!workspace) return <Note busy>Loading the Workspace…</Note>;
  if (!workspaceActions(workspace).changes.allowed) {
    return <Note>The comparison shows while the Workspace's Worktree is there.</Note>;
  }
  return <WorkspaceCompare key={workspace.id} workspace={workspace} />;
}

function WorkspaceCompare({ workspace }: { workspace: Workspace }) {
  const compare = useCompare(workspace.id);
  const [chosen, setChosen] = useState<string | null>(null);
  const base = workspace.worktree?.baseBranch ?? "the base branch";
  const files = compare.data?.files ?? [];
  const shown = files.find((file) => file.path === chosen) ?? files[0];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b px-3">
        <h2 className="min-w-0 truncate text-row font-medium text-strong">
          {workspace.worktree?.branch} against {base}
        </h2>
        {compare.data && (
          <span className="shrink-0 font-mono text-2xs text-muted-foreground">
            from {compare.data.base.slice(0, 7)}
          </span>
        )}
      </div>
      {compare.isPending ? (
        <Note busy>Comparing with {base}…</Note>
      ) : compare.isError ? (
        <Note>The comparison couldn't be made. {compare.error.message}</Note>
      ) : files.length === 0 ? (
        <Note>Nothing changed: the Workspace matches {base} where it started.</Note>
      ) : (
        <div className="flex min-h-0 flex-1">
          <ul
            aria-label={`Files changed against ${base}`}
            className="w-56 shrink-0 overflow-auto border-r bg-sidebar py-1 text-sidebar-foreground"
          >
            {files.map((file) => (
              <li key={file.path}>
                <button
                  type="button"
                  aria-current={file === shown || undefined}
                  className={cn(
                    "flex h-7 w-full items-center gap-2 px-3 text-left text-row outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-inset",
                    file === shown && "bg-sidebar-accent",
                  )}
                  onClick={() => setChosen(file.path)}
                >
                  <span
                    className={cn(
                      "min-w-0 flex-1 truncate",
                      file.status === "deleted" && "line-through",
                    )}
                  >
                    {file.path}
                  </span>
                  <span className="sr-only">
                    {file.oldPath ? `renamed from ${file.oldPath}` : file.status}
                  </span>
                  {file.binary ? (
                    <span className="shrink-0 text-2xs text-muted-foreground">binary</span>
                  ) : (
                    <LineCounts additions={file.additions} deletions={file.deletions} />
                  )}
                </button>
              </li>
            ))}
          </ul>
          {shown && <CompareDiff key={shown.path} workspaceId={workspace.id} file={shown} />}
        </div>
      )}
    </div>
  );
}

function CompareDiff({ workspaceId, file }: { workspaceId: string; file: ChangedFile }) {
  const diff = useCompareDiff(workspaceId, file.path);
  const sideBySide = useDiffView((state) => state.sideBySide);
  const setSideBySide = useDiffView((state) => state.setSideBySide);
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b px-3">
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-strong">
          {file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}
        </span>
        <Button
          variant="toggle"
          size="icon-xs"
          aria-label="Side by side"
          title="Side by side"
          aria-pressed={sideBySide}
          onClick={() => setSideBySide(!sideBySide)}
        >
          <Columns2 />
        </Button>
      </div>
      <div className="min-h-0 flex-1">
        {diff.isPending ? (
          <Note busy>Reading the change of {file.path}…</Note>
        ) : diff.isError ? (
          <Note>
            The diff of {file.path} couldn't be read. {diff.error.message}
          </Note>
        ) : diff.data.unshown === "binary" ? (
          <Note>{file.path} is a binary file, whose change isn't shown here.</Note>
        ) : diff.data.unshown === "too-large" ? (
          <Note>{file.path} is too large to compare here.</Note>
        ) : (
          <ReviewDiff
            // Its own models, apart from a diff tab's of the same file.
            path={file.path}
            scope="against-base"
            original={diff.data.original ?? ""}
            modified={diff.data.modified ?? ""}
            sideBySide={sideBySide}
          />
        )}
      </div>
    </div>
  );
}

function Note({ children, busy }: { children: ReactNode; busy?: boolean }) {
  return (
    <p aria-busy={busy || undefined} className="p-4 text-row text-muted-foreground">
      {children}
    </p>
  );
}
