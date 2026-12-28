// The page at `/`, which leads on to where the person was last
// (`routes/index.tsx`). It shows only when there is nowhere to go: a Loom
// without a Project.

import { Button } from "@loom/ui/components/button";
import { Link, Navigate } from "@tanstack/react-router";
import { FolderPlus } from "lucide-react";
import { useProjects } from "../projects/projects-query.ts";
import { useSettings } from "../settings/settings-query.ts";
import { doctorLink, projectLink } from "./links.ts";
import { useNew } from "./new-store.ts";
import { Page } from "./page.tsx";

export function StartPage() {
  const first = useProjects()?.[0];
  const firstRun = useSettings()?.firstRunDone === false;
  // One was added elsewhere, in another window say.
  if (first) return <Navigate {...projectLink(first.id)} replace />;
  return (
    <Page
      title="Welcome to Loom"
      note="No Projects yet. Add a git repository to chat about it and to start a Workspace in it."
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => useNew.getState().setAddingProject(true)}>
          <FolderPlus />
          Add a Project
        </Button>
        {firstRun && (
          <Button variant="link" asChild>
            <Link {...doctorLink}>Before you start: check this machine</Link>
          </Button>
        )}
      </div>
    </Page>
  );
}
