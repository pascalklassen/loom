// A draft tab ("app.ts · Draft vs disk"): a Workspace file's draft beside the
// file on disk, opened by the "Changed on disk" bar's Compare
// (docs/decisions/ui-and-editor.md, Monaco). The disk is on the left, the
// draft on the right; Keep mine and Take theirs above them decide, as they do
// in the file's own tab. The tab follows both: a new save or a new file on
// disk shows at once.

import type { ReactNode } from "react";
import { ReviewDiff } from "../code/review-diff.tsx";
import type { PanelProps } from "../workbench/panels.tsx";
import { useWorkbenchPlace } from "../workbench/place.ts";
import { useDraft } from "./drafts.ts";
import { ChangedOnDisk, Framed } from "./file-tab.tsx";
import { checkoutKey, useFile } from "./files-query.ts";

export function DraftDiffTab({ params }: PanelProps) {
  const { workspaceId } = useWorkbenchPlace();
  if (!params.path) return <Note>This tab names no file.</Note>;
  if (!workspaceId) {
    return <Note>Drafts are a Workspace's. Choose a Workspace to compare {params.path}.</Note>;
  }
  return <DraftAgainstDisk workspaceId={workspaceId} path={params.path} />;
}

function DraftAgainstDisk({ workspaceId, path }: { workspaceId: string; path: string }) {
  const file = useFile({ workspaceId }, path);
  const draft = useDraft(workspaceId, path);
  if (file.isPending) return <Note busy>Reading {path}…</Note>;
  if (file.isError) {
    return (
      <Note>
        {path} couldn't be read. {file.error.message}
      </Note>
    );
  }
  if (!draft) return <Note>No draft of {path}: it is saved, or was dropped.</Note>;
  if (file.data.unshown === "binary" || file.data.unshown === "too-large") {
    return <Note>{path} on disk isn't shown here, so it can't be compared.</Note>;
  }
  const changedOnDisk = draft.base !== file.data.hash;
  return (
    <Framed
      bar={
        changedOnDisk ? (
          <ChangedOnDisk workspaceId={workspaceId} path={path} file={file.data} />
        ) : null
      }
    >
      <ReviewDiff
        path={path}
        scope={`draft/${checkoutKey({ workspaceId })}`}
        original={file.data.content ?? ""}
        modified={draft.content}
      />
    </Framed>
  );
}

function Note({ children, busy }: { children: ReactNode; busy?: boolean }) {
  return (
    <p aria-busy={busy || undefined} className="p-4 text-row text-muted-foreground">
      {children}
    </p>
  );
}
