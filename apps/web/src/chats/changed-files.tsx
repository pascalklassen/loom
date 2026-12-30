// What a turn changed, in the chat: a small summary of its Pages and its files that
// takes the place of its edits when it ends. A click on one folds what changed in it
// open and closed right there.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { useRouter } from "@tanstack/react-router";
import { FileCode2 } from "lucide-react";
import type { ReactNode } from "react";
import { FolderPath } from "../files/folder-path.tsx";
import { ShowMore } from "../shell/show-more.tsx";
import { openTab } from "../workbench/open-tab.ts";
import { fileTabOf, panelId } from "../workbench/panel-kinds.ts";
import { fileName, folderOf, useCheckoutPath } from "./checkout-path.ts";
import { EditDiff, LineCounts } from "./edit-diff.tsx";
import { FoldRow } from "./fold-row.tsx";
import { useFold } from "./folds.ts";
import { ChangedPages } from "./page-changes.tsx";
import type { ChangedFile, TranscriptRow } from "./transcript.ts";
import { LeftAsItIs, UndoButton, useUndoneInTurn } from "./turn-undo.tsx";

/** How many files show before the rest is asked for. */
const shownFiles = 3;

/** Opens a file a tool call names as a tab in Code; nothing for one outside the checkout. */
export function OpenFile({ path }: { path: string }) {
  const router = useRouter();
  const inCheckout = useCheckoutPath(path);
  if (!inCheckout) return null;
  return (
    <Button
      variant="ghost"
      size="xs"
      title={t("chats.changed.openInCode", { file: inCheckout })}
      onClick={() => openTab(router, panelId(fileTabOf(inCheckout)))}
    >
      {t("chats.changed.openFile")}
    </Button>
  );
}

/**
 * What a turn changed: every Page, then the files, three at first. What it changed
 * in Pages has its Undo here; the files are taken back with git, in Changes.
 */
export function ChangedInTurn({
  sessionId,
  row,
}: {
  sessionId: string;
  row: Extract<TranscriptRow, { kind: "changes" }>;
}) {
  const { id, pages, files } = row;
  const rows = pages.filter(({ rowOf }) => rowOf);
  const others = pages.filter(({ rowOf }) => !rowOf);
  const undone = useUndoneInTurn(sessionId, row);
  const undo = undone.undoOf();
  const all = useFold(`${id} all`);
  const shown = all.open ? files : files.slice(0, shownFiles);
  const hidden = files.length - shown.length;
  return (
    <div
      role="group"
      aria-label={t("chats.changed.inTurn")}
      className="my-2 flex flex-col rounded-xl border p-1.5 text-row"
    >
      {(pages.length > 0 || files.length > 1) && (
        <div className="flex items-center gap-x-3 pl-2 text-xs text-muted-foreground">
          <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 py-1 whitespace-nowrap">
            {others.length > 0 && <span>{t("chats.changed.pages", { count: others.length })}</span>}
            {rows.length > 0 && <span>{t("chats.changed.rows", { count: rows.length })}</span>}
            {files.length > 0 && (
              <span className="flex items-center gap-2">
                {t("chats.changed.files", { count: files.length })}
                <LineCounts edits={files.flatMap((file) => file.edits)} />
              </span>
            )}
          </p>
          {undo && (
            <UndoButton undo={undo} size="sm" about={files.length > 0 ? "pages" : "unnamed"} />
          )}
          {pages.length > 0 && undone.ended && (
            <span className="shrink-0 pr-2">{t("chats.changed.undoEnded")}</span>
          )}
        </div>
      )}
      {pages.length > 0 && <LeftAsItIs undone={row.undone} />}
      {pages.length > 0 && (
        <ul aria-label={t("chats.changed.listPages")} className="flex flex-col">
          <ChangedPages pages={pages} fold={id} undone={undone} />
        </ul>
      )}
      {files.length > 0 && (
        <ul aria-label={t("chats.changed.listFiles")} className="flex flex-col">
          {shown.map((file) => (
            <ChangedFileRow key={file.path} file={file} fold={`${id} ${file.path}`} />
          ))}
        </ul>
      )}
      <ShowMore more={hidden} onShow={all.toggle} />
    </div>
  );
}

function ChangedFileRow({ file, fold }: { file: ChangedFile; fold: string }) {
  const path = useCheckoutPath(file.path) ?? file.path;
  return (
    <FileRow path={path} counts={<LineCounts edits={file.edits} />} fold={useFold(fold)}>
      <EditDiff edits={file.edits} className="w-full" />
      <OpenFile path={file.path} />
    </FileRow>
  );
}

/** A changed file in a list: a click folds what is under it open and closed. */
export function FileRow({
  path,
  counts,
  deleted = false,
  fold,
  children,
}: {
  /** In the checkout. */
  path: string;
  /** What it adds and removes, at the row's end. */
  counts: ReactNode;
  deleted?: boolean;
  fold: { open: boolean; fresh: boolean; toggle: () => void };
  children: ReactNode;
}) {
  return (
    <FoldRow
      icon={<FileCode2 aria-hidden />}
      name={fileName(path)}
      title={path}
      deleted={deleted}
      beside={
        <>
          {deleted && <span className="sr-only">{t("chats.changed.deletedFile")}</span>}
          <FolderPath path={folderOf(path)} className="min-w-0 flex-1 text-xs" />
        </>
      }
      end={counts}
      fold={fold}
    >
      {children}
    </FoldRow>
  );
}
