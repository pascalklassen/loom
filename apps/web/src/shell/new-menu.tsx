// "New" at the top of the sidebar: a Page, a Database, a chat or a Workspace in the Project
// the person is at, or else their first that can have it, and a Project. A Page
// goes in the Workspace they are at, if any.

import { hasRepository } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { useRouter } from "@tanstack/react-router";
import {
  Database,
  FileText,
  FolderPlus,
  GitPullRequestArrow,
  MessageCircle,
  SquarePen,
} from "lucide-react";
import { newPage } from "../pages/pages-query.ts";
import { useProjects } from "../projects/projects-query.ts";
import { pagePlaceHere, projectHere } from "./here.ts";
import { newChatLink } from "./links.ts";
import { useNew } from "./new-store.ts";

export function NewMenu() {
  const router = useRouter();
  const projects = useProjects();
  // Chats and Workspaces work on a repository.
  const none = projects !== undefined && !projects.some(hasRepository);
  const { setAddingProject, setWorkspaceIn } = useNew.getState();
  const inProject = (run: (projectId: string) => void) => () => {
    const projectId = projectHere(router);
    if (projectId) run(projectId);
  };
  const makePage = (made: { database?: true } = {}) => {
    const place = pagePlaceHere(router);
    if (place) void newPage(router, place, made);
  };
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="New" title="New">
          <SquarePen />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label="New">
        {projects !== undefined && projects.length > 0 && (
          <>
            <DropdownMenuItem onSelect={() => makePage()}>
              <FileText />
              Page
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => makePage({ database: true })}>
              <Database />
              Database
            </DropdownMenuItem>
          </>
        )}
        {!none && (
          <>
            <DropdownMenuItem
              onSelect={inProject((projectId) => void router.navigate(newChatLink({ projectId })))}
            >
              <MessageCircle />
              Chat
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={inProject(setWorkspaceIn)}>
              <GitPullRequestArrow />
              Workspace
            </DropdownMenuItem>
          </>
        )}
        {(projects === undefined || projects.length > 0) && <DropdownMenuSeparator />}
        <DropdownMenuItem onSelect={() => setAddingProject(true)}>
          <FolderPlus />
          Project
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
