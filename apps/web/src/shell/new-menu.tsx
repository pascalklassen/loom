// "New" at the top of the sidebar: a chat or a Workspace in the Project the
// person is at, or else their first, and a Project.

import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { useRouter } from "@tanstack/react-router";
import { FolderPlus, GitPullRequestArrow, MessageCircle, SquarePen } from "lucide-react";
import { useProjects } from "../projects/projects-query.ts";
import { projectHere } from "./here.ts";
import { newChatLink } from "./links.ts";
import { useNew } from "./new-store.ts";

export function NewMenu() {
  const router = useRouter();
  const none = useProjects()?.length === 0;
  const { setAddingProject, setWorkspaceIn } = useNew.getState();
  const inProject = (run: (projectId: string) => void) => () => {
    const projectId = projectHere(router);
    if (projectId) run(projectId);
  };
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-thumb" aria-label="New" title="New">
          <SquarePen />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label="New">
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
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onSelect={() => setAddingProject(true)}>
          <FolderPlus />
          Project
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
