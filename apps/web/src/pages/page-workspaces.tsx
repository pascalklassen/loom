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
import { Button } from "@loom/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { GitPullRequestArrow } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useSessions } from "../chats/sessions-query.ts";
import { useProjects } from "../projects/projects-query.ts";
import { workspaceLink } from "../shell/links.ts";
import { PageRow, PageRows, QuietStatus } from "../shell/page-rows.tsx";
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
  const section = useRef<HTMLElement>(null);
  // "Show more" is gone once pressed: the first line it showed takes the focus.
  useLayoutEffect(() => {
    if (all) section.current?.querySelectorAll("a")[linesAtFirst]?.focus();
  }, [all]);
  if (started.length === 0) return null;
  const more = started.length - linesAtFirst;
  return (
    <section ref={section} className="flex flex-col gap-1">
      <PageRows label="Workspaces from this Page">
        {(all ? started : started.slice(0, linesAtFirst)).map((workspace) => (
          <WorkspaceLine
            key={workspace.id}
            page={page}
            workspace={workspace}
            session={workspaceSession(workspace, sessions)}
          />
        ))}
      </PageRows>
      {more > 0 && !all && (
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2.5 self-start touch:-ml-3.5"
          onClick={() => setAll(true)}
        >
          Show {more} more
        </Button>
      )}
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
              {workspace.state === "failed" ? "Couldn't be made" : "Closed without landing"}
            </QuietStatus>
          )
        )
      }
      {...(!landing && { at: ended ? workspace.updatedAt : lastMoved(workspace, session) })}
      under={landing && open && <WorkspaceResult workspace={workspace} result={result} />}
    />
  );
}

/** The Project it is in, when that is another than the Page's, or was removed. */
function usePlaceOf({ projectId }: Workspace, page: Page): string | undefined {
  const project = useProjects()?.find(({ id }) => id === projectId);
  const removed = entryOfProject(useTrash(), projectId);
  if (project) return projectId === page.projectId ? undefined : project.name;
  return removed?.kind === "project" ? `${removed.project.name}, in the Trash` : undefined;
}
