// What a turn changed, in the chat: a small summary of its files that takes the
// place of its edits when it ends. A click on a file folds its diff open and
// closed right there.

import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { useRouter } from "@tanstack/react-router";
import { ChevronRight, FileCode2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { FolderPath } from "../files/folder-path.tsx";
import { openTab } from "../workbench/open-tab.ts";
import { fileTabOf, panelId } from "../workbench/panel-kinds.ts";
import { fileName, folderOf, useCheckoutPath } from "./checkout-path.ts";
import { EditDiff, LineCounts } from "./edit-diff.tsx";
import { useFold } from "./folds.ts";
import type { ChangedFile, TranscriptRow } from "./transcript.ts";

/** How many files show before the rest is asked for. */
const shownFiles = 3;

/** The arrow of what folds open: it points down while it is open. */
export function FoldArrow({ open }: { open: boolean }) {
  return (
    <ChevronRight
      aria-hidden
      data-open={open || undefined}
      className="size-3.5 shrink-0 text-muted-foreground transition-transform data-open:rotate-90"
    />
  );
}

/** What a line folded open under itself; just opened, it comes into view. */
export function Unfolded({ fresh, children }: { fresh: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (fresh) ref.current?.scrollIntoView({ block: "nearest" });
  }, [fresh]);
  return (
    <div ref={ref} className="flex w-full flex-col items-start gap-1 pt-1 pb-2">
      {children}
    </div>
  );
}

/** Opens a file a tool call names as a tab in Code; nothing for one outside the checkout. */
export function OpenFile({ path }: { path: string }) {
  const router = useRouter();
  const inCheckout = useCheckoutPath(path);
  if (!inCheckout) return null;
  return (
    <Button
      variant="ghost"
      size="xs"
      title={`Open ${inCheckout} in Code`}
      onClick={() => openTab(router, panelId(fileTabOf(inCheckout)))}
    >
      Open file
    </Button>
  );
}

/** The files a turn changed, three at first. */
export function ChangedFiles({ row }: { row: Extract<TranscriptRow, { kind: "changes" }> }) {
  const all = useFold(`${row.id} all`);
  const shown = all.open ? row.files : row.files.slice(0, shownFiles);
  const hidden = row.files.length - shown.length;
  return (
    <div
      role="group"
      aria-label="Changed in this turn"
      className="my-2 flex flex-col rounded-xl border p-1.5 text-row"
    >
      {row.files.length > 1 && (
        <p className="flex items-center gap-2 px-2 py-1 text-xs text-muted-foreground">
          {row.files.length} changed files
          <LineCounts edits={row.files.flatMap((file) => file.edits)} />
        </p>
      )}
      <ul className="flex flex-col">
        {shown.map((file, index) => (
          <ChangedFileRow
            key={file.path}
            file={file}
            fold={`${row.id} ${file.path}`}
            // "Show more" is gone once pressed: the first file it showed takes the focus.
            autoFocus={all.fresh && index === shownFiles}
          />
        ))}
      </ul>
      {hidden > 0 && (
        <Button variant="ghost" size="sm" className="self-start" onClick={all.toggle}>
          Show {hidden} more
        </Button>
      )}
    </div>
  );
}

function ChangedFileRow({
  file,
  fold,
  autoFocus,
}: {
  file: ChangedFile;
  fold: string;
  autoFocus: boolean;
}) {
  const path = useCheckoutPath(file.path) ?? file.path;
  return (
    <FileRow
      path={path}
      counts={<LineCounts edits={file.edits} />}
      fold={useFold(fold)}
      autoFocus={autoFocus}
    >
      <EditDiff edits={file.edits} className="w-full" />
      <OpenFile path={file.path} />
    </FileRow>
  );
}

/** A changed file in a list: a click folds what is under it open and closed. */
export function FileRow({
  path,
  counts,
  deleted,
  fold: { open, fresh, toggle },
  autoFocus = false,
  children,
}: {
  /** In the checkout. */
  path: string;
  /** What it adds and removes, at the row's end. */
  counts: ReactNode;
  deleted?: boolean;
  fold: { open: boolean; fresh: boolean; toggle: () => void };
  autoFocus?: boolean;
  children: ReactNode;
}) {
  // Only as it appears: a row scrolled back to takes no focus.
  const [focused] = useState(autoFocus);
  return (
    <li>
      <button
        type="button"
        autoFocus={focused}
        aria-expanded={open}
        title={path}
        className="flex min-h-8 w-full items-center gap-2 rounded-lg px-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11"
        onClick={toggle}
      >
        <FileCode2 aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className={cn("truncate font-medium text-strong", deleted && "line-through")}>
          {fileName(path)}
        </span>
        {deleted && <span className="sr-only">deleted</span>}
        <FolderPath path={folderOf(path)} className="min-w-0 flex-1 text-xs" />
        {counts}
        <FoldArrow open={open} />
      </button>
      {open && <Unfolded fresh={fresh}>{children}</Unfolded>}
    </li>
  );
}
