// The files a Workspace changed so far, each with its diff folded under it: from
// where its branch left the base branch to what is on disk now, committed or not.

import type { ChangedFile, ToolEdit } from "@loom/contract";
import { t } from "@loom/language";
import { useMemo, useState, type ReactNode } from "react";
import { FileRow, OpenFile } from "../chats/changed-files.tsx";
import { Counts, EditDiff } from "../chats/edit-diff.tsx";
import { withReason } from "../failure.ts";
import { useWholeDiff } from "../git/git-query.ts";

/** A diff with more changed lines than this would hold up the page: Code shows the file. */
const mostLines = 3000;

export function WholeChange({
  workspaceId,
  files,
}: {
  workspaceId: string;
  files: readonly ChangedFile[];
}) {
  return (
    <ul aria-label={t("workspaces.change.files")} className="flex flex-col">
      {files.map((file) => (
        <File key={file.path} workspaceId={workspaceId} file={file} />
      ))}
    </ul>
  );
}

function File({ workspaceId, file }: { workspaceId: string; file: ChangedFile }) {
  const [open, setOpen] = useState(false);
  const deleted = file.status === "deleted";
  return (
    <FileRow
      path={file.path}
      deleted={deleted}
      counts={
        file.binary ? (
          <span className="shrink-0 text-xs text-muted-foreground">
            {t("workspaces.change.binaryShort")}
          </span>
        ) : (
          <Counts added={file.additions} removed={file.deletions} />
        )
      }
      fold={{ open, fresh: open, toggle: () => setOpen(!open) }}
    >
      {file.oldPath && <Said>{t("workspaces.change.renamedFrom", { path: file.oldPath })}</Said>}
      {file.binary ? (
        <Said>{t("workspaces.change.binary")}</Said>
      ) : file.additions + file.deletions > mostLines ? (
        <Said>{t("workspaces.change.tooMany")}</Said>
      ) : (
        (file.additions + file.deletions > 0 || !file.oldPath) && (
          <FileChange workspaceId={workspaceId} file={file} />
        )
      )}
      {!deleted && <OpenFile path={file.path} />}
    </FileRow>
  );
}

function FileChange({ workspaceId, file }: { workspaceId: string; file: ChangedFile }) {
  const { path } = file;
  const diff = useWholeDiff(workspaceId, path);
  const { original = null, modified = null } = diff.data ?? {};
  // One edit of the whole file, the same one until the file changes: it is parsed once.
  const edit = useMemo<ToolEdit>(
    () => ({
      path,
      oldText: original ?? "",
      newText: modified ?? "",
      startLine: { old: 1, new: 1 },
    }),
    [path, original, modified],
  );
  if (diff.isPending) return <Said busy>{t("workspaces.change.reading")}</Said>;
  if (diff.isError) return <Said>{withReason(t("workspaces.changeReadFailed"), diff.error)}</Said>;
  if (diff.data.unshown) {
    return (
      <Said>
        {t(
          diff.data.unshown === "binary"
            ? "workspaces.change.binary"
            : "workspaces.change.tooLarge",
        )}
      </Said>
    );
  }
  if (!original && !modified) return <Said>{t("workspaces.change.empty")}</Said>;
  if (original === modified) return <Said>{t("workspaces.change.sameText")}</Said>;
  return <EditDiff edits={[edit]} className="max-h-none w-full" />;
}

function Said({ children, busy }: { children: ReactNode; busy?: boolean }) {
  return (
    <p aria-busy={busy || undefined} className="px-2 py-1 text-muted-foreground">
      {children}
    </p>
  );
}
