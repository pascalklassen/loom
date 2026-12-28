// The dialogs that make a Project or a Workspace, over whatever page shows
// (`new-store.ts` says which is open).

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@loom/ui/components/dialog";
import { useNavigate } from "@tanstack/react-router";
import { AddProjectForm } from "../projects/add-project-form.tsx";
import { useProjects } from "../projects/projects-query.ts";
import { NewWorkspaceDialog } from "../workspaces/new-workspace-dialog.tsx";
import { projectLink } from "./links.ts";
import { useNew } from "./new-store.ts";

export function NewDialogs() {
  const { addingProject, setAddingProject, workspaceIn, setWorkspaceIn } = useNew();
  const project = useProjects()?.find((candidate) => candidate.id === workspaceIn);
  const navigate = useNavigate();
  return (
    <>
      <Dialog open={addingProject} onOpenChange={setAddingProject}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add a Project</DialogTitle>
            <DialogDescription>
              A Project is a git repository Loom works in. Its files stay where they are.
            </DialogDescription>
          </DialogHeader>
          <AddProjectForm
            onAdded={({ id }) => {
              setAddingProject(false);
              void navigate(projectLink(id));
            }}
          />
        </DialogContent>
      </Dialog>
      <NewWorkspaceDialog
        projectId={project?.id ?? null}
        onProjectChange={setWorkspaceIn}
        onClose={() => setWorkspaceIn(null)}
        onAddProject={() => {
          setWorkspaceIn(null);
          setAddingProject(true);
        }}
      />
    </>
  );
}
