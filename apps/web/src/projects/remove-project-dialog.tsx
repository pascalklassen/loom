// Before a Project with Pages leaves Loom: how much goes into the Trash with it.

import { t } from "@loom/language";
import { hasRepository, type Project } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@loom/ui/components/dialog";
import { useQueryClient } from "@tanstack/react-query";
import { useKnown } from "../shell/trail.ts";
import { removeProject } from "../trash/deleting.ts";
import { projectHolds } from "../trash/trash-words.ts";
import { useRemoveProject } from "./remove-project-store.ts";

const close = () => useRemoveProject.setState({ open: false });

export function RemoveProjectDialog() {
  const { open, project } = useRemoveProject();
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          useRemoveProject.getState().opener?.focus();
        }}
      >
        {project && <Question project={project} />}
      </DialogContent>
    </Dialog>
  );
}

function Question({ project }: { project: Project }) {
  const queryClient = useQueryClient();
  const known = useKnown();
  const pages = known.pages.filter(({ projectId }) => projectId === project.id).length;
  return (
    <>
      <DialogHeader>
        <DialogTitle className="mr-6 wrap-anywhere">
          {t("projects.askRemove", { project: project.name })}
        </DialogTitle>
        <DialogDescription>
          {t("projects.goesToTrash", { holds: projectHolds(project.id, pages, known) })}
          {hasRepository(project) && ` ${t("projects.filesUntouched")}`}
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        {/* First, so the dialog opens on it. */}
        <Button variant="outline" onClick={close}>
          {t("common.cancel")}
        </Button>
        <Button
          onClick={() => {
            close();
            void removeProject(queryClient, project);
          }}
        >
          {t("projects.removeIt")}
        </Button>
      </DialogFooter>
    </>
  );
}
