// A file tab (plan phase 8): one file of the place's checkout, read-only in
// Monaco. Editing and saving come in a later step; a binary or very large
// file says why it isn't shown. A Workspace's tab follows its file on disk
// (plan step 8.7): new content shows as it lands, and a deleted file's tab
// stays, saying so, until the person closes it.

import type { CheckoutRef } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import type { ReactNode } from "react";
import { FileView } from "../code/file-view.tsx";
import { useDockApi } from "../workbench/dock-api.ts";
import { panelId } from "../workbench/panel-kinds.ts";
import type { PanelProps } from "../workbench/panels.tsx";
import { useWorkbenchPlace } from "../workbench/place.ts";
import { checkoutKey, checkoutOf, useFile } from "./files-query.ts";

export function FileTab({ params }: PanelProps) {
  const checkout = checkoutOf(useWorkbenchPlace());
  if (!params.path) return <Note>This tab names no file.</Note>;
  if (!checkout) return <Note>Choose a Workspace or a Project to open {params.path}.</Note>;
  return <OpenFile key={checkoutKey(checkout)} checkout={checkout} path={params.path} />;
}

function OpenFile({ checkout, path }: { checkout: CheckoutRef; path: string }) {
  const file = useFile(checkout, path);
  if (file.isPending) return <Note busy>Opening {path}…</Note>;
  if (file.isError) {
    return (
      <Note>
        {path} couldn't be opened. {file.error.message}
      </Note>
    );
  }
  if (file.data.unshown === "deleted") return <DeletedFile path={path} />;
  if (file.data.unshown === "binary") {
    return <Note>{path} is a binary file, which isn't shown here.</Note>;
  }
  if (file.data.unshown === "too-large" || file.data.content === null) {
    return <Note>{path} is too large to show here.</Note>;
  }
  return (
    <div className="h-full">
      {/* The checkout in the model's path keeps two checkouts' copies of a file apart. */}
      <FileView path={`${checkoutKey(checkout)}/${path}`} code={file.data.content} />
    </div>
  );
}

/** The tab of a file that isn't on disk: it stays until closed, and shows the file again if it comes back. */
function DeletedFile({ path }: { path: string }) {
  const api = useDockApi((state) => state.api);
  return (
    <div className="flex flex-col items-start gap-3 p-4">
      <p className="text-row text-muted-foreground">
        <span className="font-mono text-strong line-through">{path}</span> was deleted. If it comes
        back, it shows here again.
      </p>
      {api && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => api.getPanel(panelId({ kind: "file", path }))?.api.close()}
        >
          Close the tab
        </Button>
      )}
    </div>
  );
}

function Note({ children, busy }: { children: ReactNode; busy?: boolean }) {
  return (
    <p aria-busy={busy || undefined} className="p-4 text-row text-muted-foreground">
      {children}
    </p>
  );
}
