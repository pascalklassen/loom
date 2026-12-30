// The status line under the code: at its start the checkout's branch and how
// many files its Workspace changed, which leads to Changes; at its end, for the
// open file, where the cursor is, the indentation and the language. Where it is
// short, as between two sidebars, the last two go first; the branch, the count
// and the cursor's place stay.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { GitBranch } from "lucide-react";
import { useEditorStatus } from "../code/editor-status.ts";
import { checkoutOf, fileModelPath } from "../files/files-query.ts";
import { useChangedCount } from "../git/git-query.ts";
import { useProjects } from "../projects/projects-query.ts";
import { useWorkspace } from "../workspaces/workspaces-query.ts";
import { editsFile, tabParams } from "./panel-kinds.ts";
import { useActiveTab, type WorkbenchPlace } from "./place.ts";

export function StatusBar({
  place,
  showChanges,
}: {
  place: WorkbenchPlace;
  /** Opens Changes, which only a Workspace has. */
  showChanges: () => void;
}) {
  const branch = useBranch(place);
  const changed = useChangedCount(place.workspaceId);
  const face = (
    <>
      <GitBranch aria-hidden className="size-3.5 shrink-0 @max-2xs/status:hidden" />
      <span className="sr-only">{t("workbench.branch")}</span>
      <span className="truncate font-mono" data-testid="branch">
        {branch}
      </span>
    </>
  );
  return (
    <footer
      aria-label={t("workbench.status")}
      className="@container/status flex min-h-8 shrink-0 items-center gap-2 bg-background px-2 text-2xs whitespace-nowrap text-muted-foreground tabular-nums"
    >
      {branch && !place.workspaceId && (
        <span className="flex min-w-0 items-center gap-1.5 px-2">{face}</span>
      )}
      {branch && place.workspaceId && (
        <Button
          variant="status"
          size="xs"
          className="min-w-0 shrink"
          title={t("git.diff.show")}
          onClick={showChanges}
        >
          {face}
          {changed !== undefined && (
            <span className="shrink-0 pl-1.5" data-testid="changes">
              {changed === 0
                ? t("workbench.noChanges")
                : t("workbench.changes", { count: changed })}
            </span>
          )}
        </Button>
      )}
      <EditorStatusItems place={place} />
    </footer>
  );
}

/** The active file tab's editor: cursor, indentation, language. */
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
    <span
      className="ml-auto flex shrink-0 items-center gap-4 pr-2 pl-2 @max-2xs/status:pl-0"
      data-testid="editor-status"
    >
      <span>
        {t("workbench.cursor", {
          line: String(status.line),
          column: String(status.column),
        })}
        {status.selected > 0 && (
          <span className="@max-xs/status:hidden">
            {" "}
            {t("workbench.selected", { number: String(status.selected) })}
          </span>
        )}
      </span>
      <span className="@max-lg/status:hidden">{status.indentation}</span>
      <span className="@max-xs/status:hidden">{status.language}</span>
    </span>
  );
}

/** A Workspace's branch, or the base branch of a Project's main checkout. */
function useBranch(place: WorkbenchPlace): string | undefined {
  const workspace = useWorkspace(place.workspaceId ?? "");
  const project = useProjects()?.find((candidate) => candidate.id === place.projectId);
  if (place.workspaceId) return workspace?.worktree?.branch;
  return project?.baseBranch ?? undefined;
}
