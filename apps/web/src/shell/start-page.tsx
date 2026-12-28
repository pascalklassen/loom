// The page at `/`, which leads on to where the person was last
// (`routes/index.tsx`). It shows only when there is nowhere to go: a Loom
// without a Project.

import { Button } from "@loom/ui/components/button";
import { Navigate } from "@tanstack/react-router";
import { FolderPlus } from "lucide-react";
import { useProjects } from "../projects/projects-query.ts";
import { projectLink } from "./links.ts";
import { useNew } from "./new-store.ts";
import { Page } from "./page.tsx";

export function StartPage() {
  const first = useProjects()?.[0];
  // One was added elsewhere, in another window say.
  if (first) return <Navigate {...projectLink(first.id)} replace />;
  return (
    <Page
      title="Welcome to Loom"
      note="No Projects yet. Add a git repository to chat about it and to start a Workspace in it."
    >
      <Button className="self-start" onClick={() => useNew.getState().setAddingProject(true)}>
        <FolderPlus />
        Add a Project
      </Button>
    </Page>
  );
}
