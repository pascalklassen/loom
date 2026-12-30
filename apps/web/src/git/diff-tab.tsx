// A diff tab ("crossfade.ts · Diff"): one file's staged or unstaged change in
// Monaco's DiffEditor, side by side or in one column (always one on a phone). Its header switches
// between the two changes and stages or unstages the whole file; each hunk has
// its own Stage hunk or Unstage hunk; Next file goes on to the next file with a
// change on the same side. It follows the Worktree: a new status or a change on
// disk reads it again.

import type { DiffSide, GitFile, GitFileDiff, Workspace } from "@loom/contract";
import { workspaceActions } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { ArrowRight, Columns2, FileDiff } from "lucide-react";
import { useRouter } from "@tanstack/react-router";
import { useId } from "react";
import type { HunkAction } from "../code/hunk-bars.tsx";
import { ReviewDiff } from "../code/review-diff.tsx";
import { couldnt } from "../failure.ts";
import { openSectionHere } from "../workbench/open-tab.ts";
import type { PanelProps } from "../workbench/panels.tsx";
import { useWorkbenchPlace } from "../workbench/place.ts";
import { useTabOpener } from "../workbench/tab-opener.ts";
import { withheldWords } from "../workspaces/withheld.ts";
import { useWorkspace } from "../workspaces/workspaces-query.ts";
import { diffKey, useDiffView } from "./diff-view-store.ts";
import { LineCounts } from "./git-badge.tsx";
import { defaultSide, sidePaths, useGitDiff, useGitStatus, useStaging } from "./git-query.ts";
import { Note } from "../shell/note.tsx";
import { useWideScreen } from "../shell/use-wide-screen.ts";

export function DiffTab({ params }: PanelProps) {
  const { workspaceId } = useWorkbenchPlace();
  const workspace = useWorkspace(workspaceId ?? "");
  if (!params.path) return <Note>This tab names no file.</Note>;
  if (!workspaceId) {
    return <Note>Diffs show a Workspace's changes. Choose a Workspace to see {params.path}.</Note>;
  }
  if (!workspace) return <Note busy>Opening the diff of {params.path}…</Note>;
  return <WorkspaceDiff key={workspace.id} workspace={workspace} path={params.path} />;
}

function WorkspaceDiff({ workspace, path }: { workspace: Workspace; path: string }) {
  const status = useGitStatus(workspace.id);
  const chosen = useDiffView((state) => state.sides[diffKey(workspace.id, path)]);
  const side = chosen ?? defaultSide(status.data, path);
  const setSide = useDiffView((state) => state.setSide);
  const sideBySide = useDiffView((state) => state.sideBySide);
  const setSideBySide = useDiffView((state) => state.setSideBySide);
  const diff = useGitDiff(workspace.id, path, side);
  const staging = useStaging(workspace.id);
  const openTab = useTabOpener();
  const router = useRouter();
  const wide = useWideScreen();

  const files = sidePaths(status.data, side);
  const file = fileOn(status.data, side, path);
  const next = files.length > 0 ? files[(files.indexOf(path) + 1) % files.length] : undefined;
  const stageAnswer = workspaceActions(workspace).stage;
  const canStage = stageAnswer.allowed;
  const whyId = useId();
  const why = canStage ? undefined : whyId;
  const conflicted = status.data?.conflicted.some((candidate) => candidate.path === path);

  /** Stage hunk on the unstaged change, Unstage hunk on the staged one; a conflict is staged whole. */
  const hunkAction = (shown: GitFileDiff): HunkAction | undefined =>
    file && !conflicted
      ? {
          label: side === "staged" ? "Unstage hunk" : "Stage hunk",
          // While the diff is read again (after a stage, say), its hunks are the old
          // diff's: a second press would name a stale hunk and be refused.
          disabled: !canStage || staging.isPending || diff.isFetching,
          describedBy: why,
          onAction: (hunk) =>
            staging.mutate({
              action: side === "staged" ? "unstageHunk" : "stageHunk",
              path,
              hunk,
              diffHash: shown.hash,
            }),
        }
      : undefined;

  const goTo = (nextPath: string) => {
    setSide(workspace.id, nextPath, side);
    openTab({ kind: "diff", path: nextPath, preview: true });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-9 shrink-0 items-center gap-2 max-md:flex-wrap max-md:gap-y-0 max-md:pt-1.5 border-b px-3">
        <span className="min-w-0 truncate font-mono text-xs text-strong">{path}</span>
        {file && !file.binary && (
          <LineCounts additions={file.additions} deletions={file.deletions} />
        )}
        {/* On a phone the actions sit on a line of their own, under the path. */}
        <span className="flex-1 max-md:basis-full" />
        <div role="group" aria-label="Which change" className="flex items-center">
          {(["unstaged", "staged"] as const).map((each) => (
            <Button
              key={each}
              variant="toggle"
              size="xs"
              aria-pressed={side === each}
              onClick={() => setSide(workspace.id, path, each)}
            >
              {each === "unstaged" ? "Unstaged" : "Staged"}
            </Button>
          ))}
        </div>
        {/* A phone has room for one column. */}
        {wide && (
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
        )}
        <Button
          variant="outline"
          size="xs"
          disabled={!file || !canStage || staging.isPending}
          aria-describedby={why}
          onClick={() => staging.mutate({ action: side === "staged" ? "unstage" : "stage", path })}
        >
          {side === "staged" ? "Unstage" : conflicted ? "Mark resolved" : "Stage"}
        </Button>
      </div>
      {!stageAnswer.allowed && (
        <p id={whyId} className="border-b px-3 py-1.5 text-2xs text-muted-foreground">
          {withheldWords("staging", stageAnswer.reason)}
        </p>
      )}
      {staging.isError && (
        <p role="alert" className="px-3 py-2 text-row text-destructive">
          {couldnt("change what is staged", staging.error)}
        </p>
      )}
      <div className="min-h-0 flex-1">
        {diff.isPending ? (
          <Note busy>
            Reading the {side} change of {path}…
          </Note>
        ) : diff.isError ? (
          <Note>{couldnt(`read the diff of ${path}`, diff.error)}</Note>
        ) : diff.data.unshown === "binary" ? (
          <Note>{path} is a binary file, whose change isn't shown here.</Note>
        ) : diff.data.unshown === "too-large" ? (
          <Note>{path} is too large to compare here.</Note>
        ) : diff.data.original === diff.data.modified ? (
          <Note>
            No {side} changes in {path}.
          </Note>
        ) : (
          <ReviewDiff
            key={side}
            path={path}
            original={diff.data.original ?? ""}
            modified={diff.data.modified ?? ""}
            sideBySide={sideBySide}
            hunkAction={hunkAction(diff.data)}
          />
        )}
      </div>
      {files.length > 0 && (
        <div className="flex min-h-8 shrink-0 items-center gap-2 border-t px-2">
          <Button
            variant="ghost"
            size="xs"
            title="Show the changes"
            onClick={() => openSectionHere(router, "changes")}
          >
            <FileDiff />
            {files.length === 1 ? "1 file" : `${files.length} files`} {side}
          </Button>
          <span className="flex-1" />
          {next && next !== path && (
            <Button variant="ghost" size="xs" onClick={() => goTo(next)}>
              Next file
              <ArrowRight />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** The file's entry on that side, when it has a change there. */
function fileOn(
  status: ReturnType<typeof useGitStatus>["data"],
  side: DiffSide,
  path: string,
): GitFile | undefined {
  if (!status) return undefined;
  const files = side === "staged" ? status.staged : [...status.conflicted, ...status.unstaged];
  return files.find((file) => file.path === path);
}
