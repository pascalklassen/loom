// The dialogs that make a Project or a Workspace, or give a Project its
// repository, over whatever page shows (`new-store.ts` says which is open).

import { t } from "@loom/language";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@loom/ui/components/dialog";
import { useNavigate } from "@tanstack/react-router";
import { AddRepositoryDialog } from "../projects/add-repository-dialog.tsx";
import { NewProjectForm } from "../projects/new-project-form.tsx";
import { useProjects } from "../projects/projects-query.ts";
import { NewWorkspaceDialog } from "../workspaces/new-workspace-dialog.tsx";
import { projectLink } from "./links.ts";
import { useNew } from "./new-store.ts";

export function NewDialogs() {
  const {
    addingProject,
    setAddingProject,
    workspaceIn,
    setWorkspaceIn,
    repositoryFor,
    setRepositoryFor,
  } = useNew();
  const navigate = useNavigate();
  const projects = useProjects() ?? [];
  const project = projects.find((each) => each.id === workspaceIn);
  return (
    <>
      <Dialog open={addingProject} onOpenChange={setAddingProject}>
        <DialogContent aria-describedby={undefined}>
          <NewProjectForm
            heading={(nameId) => (
              <DialogHeader>
                <DialogTitle>
                  <label htmlFor={nameId}>{t("projects.called")}</label>
                </DialogTitle>
              </DialogHeader>
            )}
            onMade={({ id }) => {
              setAddingProject(false);
              void navigate(projectLink(id));
            }}
          />
        </DialogContent>
      </Dialog>
      <AddRepositoryDialog
        project={projects.find((each) => each.id === repositoryFor) ?? null}
        onClose={() => setRepositoryFor(null)}
      />
      <NewWorkspaceDialog
        projectId={project?.id ?? null}
        onProjectChange={setWorkspaceIn}
        onClose={() => setWorkspaceIn(null)}
        onAddProject={() => {
          setWorkspaceIn(null);
          setAddingProject(true);
        }}
        onAddRepository={(projectId) => {
          setWorkspaceIn(null);
          setRepositoryFor(projectId);
        }}
      />
    </>
  );
}
