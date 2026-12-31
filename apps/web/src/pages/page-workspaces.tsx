// The Workspaces started from a Page, under its title: a line for each, the newest
// first, that opens it and says how it is doing or how it ended. It is no part of the
// text; Claude reads the same lines with the Page. One that landed folds open to what
// it changed, its Result, in Claude's words or the person's own.

import {
  workspaceSession,
  workspacesFrom,
  workspaceStateFacts,
  type Page,
  type Session,
  type Workspace,
} from "@loom/contract";
import { t } from "@loom/language";
import { Fold } from "@loom/ui/components/fold";
import { useQuery } from "@tanstack/react-query";
import { GitPullRequestArrow } from "lucide-react";
import { useState } from "react";
import { useSessions } from "../chats/sessions-query.ts";
import { useProjects } from "../projects/projects-query.ts";
import { workspaceLink } from "../shell/links.ts";
import { PageRow, PageRows, QuietStatus } from "../shell/page-rows.tsx";
import { ShowMore } from "../shell/show-more.tsx";
import { entryOfProject, useTrash } from "../trash/trash-query.ts";
import { WorkspaceStateTag } from "../workspaces/workspace-state.tsx";
import { lastMoved } from "../workspaces/workspace-summary.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { LandedFold, useResult, WorkspaceResult } from "./workspace-result.tsx";

const linesAtFirst = 3;

/** Nothing for a Page that no Workspace was started from. */
export function PageWorkspaces({ page }: { page: Page }) {
  const started = workspacesFrom(useQuery(workspacesQuery).data ?? [], page.id);
  const sessions = useSessions() ?? [];
  const [all, setAll] = useState(false);
  if (started.length === 0) return null;
  return (
    <section className="flex flex-col gap-1">
      <PageRows label={t("pages.workspaces.from")}>
        {(all ? started : started.slice(0, linesAtFirst)).map((workspace) => (
          <WorkspaceLine
            key={workspace.id}
            page={page}
            workspace={workspace}
            session={workspaceSession(workspace, sessions)}
          />
        ))}
      </PageRows>
      <ShowMore inLine more={all ? 0 : started.length - linesAtFirst} onShow={() => setAll(true)} />
    </section>
  );
}

function WorkspaceLine({
  page,
  workspace,
  session,
}: {
  page: Page;
  workspace: Workspace;
  session: Session | undefined;
}) {
  const { ended } = workspaceStateFacts[workspace.state];
  const { landing } = workspace;
  const [open, setOpen] = useState(false);
  const result = useResult(workspace, () => setOpen(true));
  return (
    <PageRow
      icon={<GitPullRequestArrow aria-hidden />}
      title={workspace.title}
      link={workspaceLink(workspace)}
      where={usePlaceOf(workspace, page)}
      status={!ended && <WorkspaceStateTag workspace={workspace} session={session} />}
      outcome={
        landing ? (
          <LandedFold landing={landing} open={open} onToggle={() => setOpen(!open)} />
        ) : (
          ended && (
            <QuietStatus>
              {workspace.state === "failed"
                ? t("pages.workspaces.notMade")
                : t("pages.workspaces.closed")}
            </QuietStatus>
          )
        )
      }
      {...(!landing && { at: ended ? workspace.updatedAt : lastMoved(workspace, session) })}
      under={
        landing && (
          <Fold open={open}>
            <WorkspaceResult workspace={workspace} result={result} />
          </Fold>
        )
      }
    />
  );
}

/** The Project it is in, when that is another than the Page's, or was removed. */
function usePlaceOf({ projectId }: Workspace, page: Page): string | undefined {
  const project = useProjects()?.find(({ id }) => id === projectId);
  const removed = entryOfProject(useTrash(), projectId);
  if (project) return projectId === page.projectId ? undefined : project.name;
  return removed?.kind === "project"
    ? t("pages.workspaces.inTrash", { project: removed.project.name })
    : undefined;
}
