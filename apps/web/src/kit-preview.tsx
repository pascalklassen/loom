// The kit on the home page until the shell arrives (plan step 2.4).

import { Button } from "@loom/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@loom/ui/components/dialog";
import { Input } from "@loom/ui/components/input";
import { applyDocumentTheme } from "@loom/ui/lib/document-theme";

export function KitPreview() {
  return (
    <section aria-label="Kit" className="flex flex-col gap-3">
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => applyDocumentTheme("light")}>
          Light
        </Button>
        <Button variant="outline" onClick={() => applyDocumentTheme("dark")}>
          Dark
        </Button>
        <Button variant="ghost" onClick={() => applyDocumentTheme("system")}>
          System
        </Button>
      </div>
      <Input placeholder="Project name" className="max-w-xs" />
      <Dialog>
        <DialogTrigger asChild>
          <Button className="w-fit">Open dialog</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename project</DialogTitle>
            <DialogDescription>The name shows in the sidebar.</DialogDescription>
          </DialogHeader>
          <Input defaultValue="loom" />
          <DialogFooter showCloseButton>
            <Button>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
