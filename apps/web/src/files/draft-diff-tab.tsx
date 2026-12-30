// A draft tab ("app.ts · Draft vs disk"): a Workspace file's draft beside the
// file on disk, opened by the "Changed on disk" bar's Compare. The disk is on
// the left, the draft on the right; Keep mine and Take theirs above them
// decide, as they do in the file's own tab. The tab follows both: a new save or
// a new file on disk shows at once.

import { t } from "@loom/language";
import { ReviewDiff } from "../code/review-diff.tsx";
import { withReason } from "../failure.ts";
import type { PanelProps } from "../workbench/panels.tsx";
import { useWorkbenchPlace } from "../workbench/place.ts";
import { useDraft } from "./drafts.ts";
import { ChangedOnDisk, Framed } from "./file-tab.tsx";
import { checkoutKey, useFile } from "./files-query.ts";
import { Note } from "../shell/note.tsx";

export function DraftDiffTab({ params }: PanelProps) {
  const { workspaceId } = useWorkbenchPlace();
  if (!params.path) return <Note>{t("files.noFile")}</Note>;
  if (!workspaceId) {
    return <Note>{t("files.draft.ofWorkspace", { path: params.path })}</Note>;
  }
  return <DraftAgainstDisk workspaceId={workspaceId} path={params.path} />;
}

function DraftAgainstDisk({ workspaceId, path }: { workspaceId: string; path: string }) {
  const file = useFile({ workspaceId }, path);
  const draft = useDraft(workspaceId, path);
  if (file.isPending) return <Note busy>{t("files.reading", { path })}</Note>;
  if (file.isError) {
    return <Note>{withReason(t("files.readFailed", { path }), file.error)}</Note>;
  }
  if (!draft) return <Note>{t("files.draft.none", { path })}</Note>;
  if (file.data.unshown === "binary" || file.data.unshown === "too-large") {
    return <Note>{t("files.draft.notShown", { path })}</Note>;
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
