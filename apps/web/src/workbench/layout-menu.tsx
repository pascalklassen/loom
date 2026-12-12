// The layout menu (Relay), at the end of the top bar: save the current layout
// under a name, restore a named one on this Workspace, delete one, or go back
// to the default layout (docs/STYLEGUIDE.md, A way back out). The server
// keeps named layouts; restoring one never touches drafts (`workbench.tsx`).
// The palette offers the same commands (`layout-commands.ts`).

import type { WorkbenchLayout } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@loom/ui/components/dialog";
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
import { Input } from "@loom/ui/components/input";
import { ChevronDown } from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";
import { useLayoutCommands } from "./layout-commands.ts";
import { useNamedLayoutChanges, useNamedLayouts } from "./layout-query.ts";

export interface LayoutMenuProps {
  /** The layout on screen now, as the server keeps it. */
  current: () => WorkbenchLayout | undefined;
  /** Restores a layout on the place shown; null restores the default layout. */
  restore: (layout: WorkbenchLayout | null) => void;
}

export function LayoutMenu({ current, restore }: LayoutMenuProps) {
  const named = useNamedLayouts() ?? [];
  const { remove } = useNamedLayoutChanges();
  // The palette's "Save the layout…" opens the same dialog.
  const saving = useLayoutCommands((state) => state.saving);
  const setSaving = useLayoutCommands((state) => state.setSaving);
  // The dialog goes with the menu: shown again later, it starts closed.
  useEffect(() => () => useLayoutCommands.getState().setSaving(false), []);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Layout menu">
            <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" aria-label="Layout menu">
          <DropdownMenuItem onSelect={() => setSaving(true)}>Save layout…</DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger disabled={named.length === 0}>
              Restore layout
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {named.map(({ name, layout }) => (
                <DropdownMenuItem key={name} onSelect={() => restore(layout)}>
                  {name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger disabled={named.length === 0}>
              Delete layout
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {named.map(({ name }) => (
                <DropdownMenuItem key={name} onSelect={() => remove.mutate({ name })}>
                  {name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => restore(null)}>Default layout</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {saving && (
        <SaveLayoutDialog
          onClose={() => setSaving(false)}
          taken={named.map(({ name }) => name)}
          current={current}
        />
      )}
    </>
  );
}

/** Asks for a name, then saves the layout on screen under it. Mounted while it shows. */
function SaveLayoutDialog({
  onClose,
  taken,
  current,
}: {
  onClose: () => void;
  taken: string[];
  current: () => WorkbenchLayout | undefined;
}) {
  const field = useId();
  const [name, setName] = useState("");
  const { save } = useNamedLayoutChanges();
  const trimmed = name.trim();
  const replaces = taken.includes(trimmed);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const layout = current();
    if (!trimmed || !layout) return;
    save.mutate({ name: trimmed, layout }, { onSuccess: onClose });
  };

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <form onSubmit={submit} aria-label="Save the layout" className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Save the layout</DialogTitle>
            <DialogDescription>
              Its groups and tabs, under a name. It restores on any Workspace.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1 text-row">
            <label htmlFor={field}>Name</label>
            <Input
              id={field}
              value={name}
              maxLength={80}
              autoComplete="off"
              onChange={(event) => setName(event.target.value)}
              placeholder="Review, say"
            />
            {replaces && (
              <p className="text-2xs text-muted-foreground">
                This replaces the layout named {trimmed}.
              </p>
            )}
          </div>
          {save.isError && (
            <p role="alert" className="text-row text-destructive">
              Couldn't save the layout: {save.error.message}
            </p>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={!trimmed || save.isPending}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
