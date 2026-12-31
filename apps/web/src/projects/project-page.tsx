// A Project's page: a message box that starts a Chat in it, its open
// Workspaces, its Pages, its Templates, every one of its Chats, and its Workspaces that
// are closed. While it has none of these, but maybe Templates, it offers what to start
// with. Without a repository it has no Workspaces. Its name, base branch and commands are
// in "Project settings", in its "…".

import { t } from "@loom/language";
import { hasRepository, outsideTemplates, type Project } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, FolderGit2, GitPullRequestArrow } from "lucide-react";
import { ChatRows } from "../chats/chat-rows.tsx";
import { NewChatComposer } from "../chats/composer.tsx";
import { useProjectChats, useSessions } from "../chats/sessions-query.ts";
import { usePages } from "../pages/pages-query.ts";
import { PagesSection } from "../pages/pages-section.tsx";
import { ProjectTemplates } from "../pages/templates.tsx";
import { useSettings } from "../settings/settings-query.ts";
import { CodeButton } from "../shell/code-button.tsx";
import { useNew } from "../shell/new-store.ts";
import { Note } from "../shell/note.tsx";
import { Gone } from "../shell/nothing-here.tsx";
import { Page, PageSection } from "../shell/page.tsx";
import { CornerMenu } from "../shell/corner-menu.tsx";
import { TopBarEnd } from "../shell/top-bar.tsx";
import { allChatsHash } from "../shell/tree-nodes.tsx";
import { orderWorkspaces } from "../workspaces/workspace-order.ts";
import { WorkspaceRows } from "../workspaces/workspace-rows.tsx";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { ProjectMark } from "./project-mark.tsx";
import { useProjectMenu } from "./project-menu.ts";
import { useProjects } from "./projects-query.ts";
import { StartWith } from "./start-with.tsx";

export function ProjectPage({ projectId }: { projectId: string }) {
  const projects = useProjects();
  const project = projects?.find((candidate) => candidate.id === projectId);
  if (!projects) return <Note busy>{t("projects.loading")}</Note>;
  if (!project) return <Gone note={t("projects.gone")} />;
  return <OpenProject project={project} />;
}

function OpenProject({ project }: { project: Project }) {
  const workspaces = useQuery(workspacesQuery).data;
  // The same order as in the tree.
  const { live, closed } = orderWorkspaces(
    (workspaces ?? []).filter((workspace) => workspace.projectId === project.id),
    useSettings()?.workspaceOrder[project.id],
  );
  const chats = useProjectChats(project.id);
  const pages = usePages();
  const known = useSessions() && workspaces && pages;
  const isEmpty =
    known !== undefined &&
    [live, closed, chats].every((each) => each.length === 0) &&
    !outsideTemplates(known).some(({ projectId }) => projectId === project.id);
  const menu = useProjectMenu()(project);
  return (
    <Page title={project.name} icon={<ProjectMark project={project} size="page" />}>
      <TopBarEnd>
        <CodeButton checkout={{ projectId: project.id }} />
      </TopBarEnd>
      <CornerMenu of={project.name} items={menu} />
      <NewChatComposer
        projectId={project.id}
        placeholder={t("projects.ask", { project: project.name })}
      />
      {!hasRepository(project) && chats.length === 0 && <WithoutRepository project={project} />}
      {hasRepository(project) && live.length === 0 && chats.length === 0 && (
        <div className="flex flex-col items-start gap-3">
          <p className="text-row text-muted-foreground">{t("projects.noChats")}</p>
          <Button variant="outline" onClick={() => useNew.getState().setWorkspaceIn(project.id)}>
            <GitPullRequestArrow />
            {t("projects.newWorkspace")}
          </Button>
        </div>
      )}
      {live.length > 0 && (
        <PageSection title={t("projects.openWorkspaces")}>
          <WorkspaceRows workspaces={live} label={t("projects.openWorkspaces")} />
        </PageSection>
      )}
      {isEmpty && <StartWith projectId={project.id} />}
      {/* Which of the two it is, isn't said before all of it is known. */}
      {known && !isEmpty && <PagesSection projectId={project.id} />}
      <ProjectTemplates projectId={project.id} />
      {chats.length > 0 && (
        // Where "All chats" in the sidebar scrolls to.
        <PageSection title={t("projects.chats")} id={allChatsHash}>
          <ChatRows chats={chats} label={t("projects.chats")} />
        </PageSection>
      )}
      {closed.length > 0 && (
        // Folded: the list only grows, and nothing in it needs the person.
        <details className="group/closed">
          <summary className="-ml-1 flex min-h-list-row w-fit list-none items-center gap-1 rounded-lg pr-2 pl-1 text-xs font-medium text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            <ChevronRight
              aria-hidden
              className="size-4 transition-transform group-open/closed:rotate-90"
            />
            {t("projects.closedWorkspaces")}
            <span className="font-normal tabular-nums">{closed.length}</span>
          </summary>
          <WorkspaceRows workspaces={closed} label={t("projects.closedWorkspaces")} />
        </details>
      )}
    </Page>
  );
}

/** What it lacks, and the way to it, which is in its "…" too. */
function WithoutRepository({ project }: { project: Project }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-row text-muted-foreground">
        {t("projects.withRepository", { project: project.name })}
      </p>
      <Button variant="outline" onClick={() => useNew.getState().setRepositoryFor(project.id)}>
        <FolderGit2 />
        {t("projects.addRepositoryMenu")}
      </Button>
    </div>
  );
}
