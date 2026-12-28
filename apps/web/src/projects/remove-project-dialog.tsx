// Before a Project with Pages leaves Loom: how much goes into the Trash with it.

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
        <DialogTitle className="mr-6 wrap-anywhere">Remove {project.name} from Loom?</DialogTitle>
        <DialogDescription>
          It goes to the Trash with its {projectHolds(project.id, pages, known)}, and can be
          restored from there.{hasRepository(project) && " Its files are untouched."}
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        {/* First, so the dialog opens on it. */}
        <Button variant="outline" onClick={close}>
          Cancel
        </Button>
        <Button
          onClick={() => {
            close();
            void removeProject(queryClient, project);
          }}
        >
          Remove
        </Button>
      </DialogFooter>
    </>
  );
}
