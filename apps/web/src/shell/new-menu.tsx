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
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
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
import { newDatabaseChoices } from "../databases/new-database.tsx";
import { newPage } from "../pages/pages-query.ts";
import { useProjects } from "../projects/projects-query.ts";
import { chatPlaceHere, pagePlaceHere, projectHere } from "./here.ts";
import { newChatLink } from "./links.ts";
import { useNew } from "./new-store.ts";
import { MenuChoices } from "./tree-menu.tsx";

export function NewMenu() {
  const router = useRouter();
  const projects = useProjects();
  const some = projects !== undefined && projects.length > 0;
  // A Workspace works on a repository.
  const none = projects !== undefined && !projects.some(hasRepository);
  const { setAddingProject, setWorkspaceIn } = useNew.getState();
  const startChat = () => {
    const place = chatPlaceHere(router);
    if (place) void router.navigate(newChatLink({ projectId: place.projectId }));
  };
  const makeWorkspace = () => {
    const projectId = projectHere(router);
    if (projectId) setWorkspaceIn(projectId);
  };
  const makePage = () => {
    const place = pagePlaceHere(router);
    if (place) void newPage(router, place);
  };
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="New" title="New">
          <SquarePen />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label="New">
        {some && (
          <>
            <DropdownMenuItem onSelect={makePage}>
              <FileText />
              Page
            </DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <Database />
                Database
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <MenuChoices choices={newDatabaseChoices(router, () => pagePlaceHere(router))} />
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuItem onSelect={startChat}>
              <MessageCircle />
              Chat
            </DropdownMenuItem>
          </>
        )}
        {!none && (
          <DropdownMenuItem onSelect={makeWorkspace}>
            <GitPullRequestArrow />
            Workspace
          </DropdownMenuItem>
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
