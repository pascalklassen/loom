// A file tab: one file of the place's checkout in Monaco. A Workspace's file is
// edited into a draft and saved into its Worktree (Ctrl S); a Project's main
// checkout is read-only, as the top bar says. A binary or very large file says why it
// isn't shown. A Workspace's tab follows its file on disk: without a draft, new
// content shows as it lands; with one, a "Changed on disk" bar lets the person
// keep theirs, take the file on disk, or compare the two. A deleted file's tab
// stays, saying so, until the person closes it. A markdown tab is this tab too,
// with its file rendered until the person turns to its source
// (`markdown-tab.tsx`).

import { Filled, slot } from "../filled.tsx";
import { workspaceActions, type CheckoutRef, type FileContent } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { touchSized } from "@loom/ui/lib/touch";
import { useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { FileWarning, Lock } from "lucide-react";
import { useState, type ReactNode } from "react";
import { FileView } from "../code/file-view.tsx";
import { withReason } from "../failure.ts";
import { MarkdownDocument } from "./markdown-document.tsx";
import { isUnfocused } from "../unfocused.ts";
import { useDockApi } from "../workbench/dock-api.ts";
import { focusInside } from "../workbench/docking.ts";
import { panelId, type FileKind } from "../workbench/panel-kinds.ts";
import type { PanelProps } from "../workbench/panels.tsx";
import { useWorkbenchPlace } from "../workbench/place.ts";
import { useTabOpener } from "../workbench/tab-opener.ts";
import { keepTab } from "../workbench/tabs.ts";
import { useWorkspace } from "../workspaces/workspaces-query.ts";
import { draftKey, useDraft, useDrafts } from "./drafts.ts";
import { checkoutKey, checkoutOf, fileModelPath, useFile } from "./files-query.ts";
import { saveDraft } from "./save-file.ts";
import { Note } from "../shell/note.tsx";

/** What a tab of a checkout file shows until its file is read: the wait, or what failed. */
export function FileNotRead({ file, path }: { file: UseQueryResult<FileContent>; path: string }) {
  if (file.isError) {
    return <Note>{withReason(t("files.openFailed", { path }), file.error)}</Note>;
  }
  return <Note busy>{t("files.opening", { path })}</Note>;
}

export function FileTab({ params }: PanelProps) {
  return <CheckoutFile kind="file" path={params.path} />;
}

/**
 * The place's file at `path`, in Monaco, or rendered as markdown while
 * `rendered`. `kind` is the tab's, so the tab can keep or close itself.
 */
export function CheckoutFile({
  kind,
  path,
  rendered = false,
}: {
  kind: FileKind;
  path: string | undefined;
  rendered?: boolean;
}) {
  const checkout = checkoutOf(useWorkbenchPlace());
  if (!path) return <Note>{t("files.noFile")}</Note>;
  if (!checkout) return <Note>{t("files.chooseToOpen", { path })}</Note>;
  return (
    <OpenFile
      key={checkoutKey(checkout)}
      checkout={checkout}
      kind={kind}
      path={path}
      rendered={rendered}
    />
  );
}

function OpenFile({
  checkout,
  kind,
  path,
  rendered,
}: {
  checkout: CheckoutRef;
  kind: FileKind;
  path: string;
  rendered: boolean;
}) {
  const file = useFile(checkout, path);
  const workspaceId = "workspaceId" in checkout ? checkout.workspaceId : null;
  const draft = useDraft(workspaceId, path);
  if (!file.isSuccess) return <FileNotRead file={file} path={path} />;
  // A draft outlives its file: the bar offers to save it back.
  if (file.data.unshown === "deleted" && !draft) return <DeletedFile kind={kind} path={path} />;
  if (file.data.unshown === "binary") {
    return <Note>{t("files.binary", { path })}</Note>;
  }
  if (file.data.unshown === "too-large") {
    return <Note>{t("files.tooLarge", { path })}</Note>;
  }
  if (workspaceId) {
    return (
      <WorkspaceFile
        workspaceId={workspaceId}
        kind={kind}
        path={path}
        file={file.data}
        rendered={rendered}
      />
    );
  }
  if (rendered) {
    return <MarkdownDocument checkout={checkout} path={path} text={file.data.content ?? ""} />;
  }
  return (
    // The checkout in the model's path keeps two checkouts' copies of a file apart.
    <FileView
      path={fileModelPath(checkout, path)}
      code={file.data.content ?? ""}
      contextPath={path}
    />
  );
}

/** A file of a Workspace's Worktree: editable while the Workspace may save. */
function WorkspaceFile({
  workspaceId,
  kind,
  path,
  file,
  rendered,
}: {
  workspaceId: string;
  kind: FileKind;
  path: string;
  file: FileContent;
  /** Markdown shown rendered: nothing is typed, so the read-only note has nothing to say. */
  rendered: boolean;
}) {
  const workspace = useWorkspace(workspaceId);
  const draft = useDraft(workspaceId, path);
  const api = useDockApi((state) => state.api);
  const openTab = useTabOpener();
  const key = draftKey(workspaceId, path);
  const model = fileModelPath({ workspaceId }, path);
  const savable = workspace ? workspaceActions(workspace).save.allowed : false;
  // The file on disk isn't the one the draft started from: the agent (or anyone) changed it.
  const changedOnDisk = draft !== undefined && draft.base !== file.hash;

  const edit = (text: string) => {
    if (!draft) {
      // Starting to edit a preview tab keeps it open.
      const panel = api?.getPanel(panelId({ kind, path }));
      if (panel) keepTab(panel);
    }
    const { edit: record, drop } = useDrafts.getState();
    record(key, text, file.hash);
    // Typed back to the file on disk: nothing is left to save.
    const { [key]: now } = useDrafts.getState().drafts;
    if (now?.content === file.content && now.base === file.hash) drop(key);
  };

  const bar = changedOnDisk ? (
    <ChangedOnDisk
      workspaceId={workspaceId}
      path={path}
      file={file}
      onCompare={() => openTab({ kind: "draft", path })}
    />
  ) : !savable && workspace && !rendered ? (
    <Bar icon={<Lock aria-hidden className="size-3.5" />}>{t("files.readOnly")}</Bar>
  ) : null;

  return (
    <Framed bar={bar}>
      {rendered ? (
        <MarkdownDocument
          checkout={{ workspaceId }}
          path={path}
          text={draft?.content ?? file.content ?? ""}
        />
      ) : (
        <FileView
          path={model}
          code={draft?.content ?? file.content ?? ""}
          onChange={savable ? edit : undefined}
          contextPath={path}
        />
      )}
    </Framed>
  );
}

/**
 * The choice when the file changed on disk under a draft: keep mine, take
 * theirs, or compare them in a draft tab (`onCompare`; the draft tab itself
 * offers no Compare).
 */
export function ChangedOnDisk({
  workspaceId,
  path,
  file,
  onCompare,
}: {
  workspaceId: string;
  path: string;
  file: FileContent;
  onCompare?: () => void;
}) {
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const deleted = file.unshown === "deleted";
  const api = useDockApi((state) => state.api);
  // The bar goes once the choice is made, and the focus with it: it passes to the
  // editor, unless that would bring up a touch screen's keyboard.
  const passFocus = () =>
    requestAnimationFrame(() => {
      const group = api?.activeGroup;
      if (group && !touchSized() && isUnfocused()) focusInside(group);
    });
  return (
    <Bar
      label={t("files.onDisk.label")}
      icon={<FileWarning aria-hidden className="size-3.5 text-modified" />}
      actions={
        <>
          <Button
            size="xs"
            variant="outline"
            disabled={saving}
            onClick={() => {
              setSaving(true);
              // Saving over the file as it is now: the draft wins.
              void saveDraft(queryClient, workspaceId, path, { overOnDisk: file.hash }).finally(
                () => {
                  setSaving(false);
                  passFocus();
                },
              );
            }}
          >
            {t("files.onDisk.keepMine")}
          </Button>
          <Button
            size="xs"
            variant="outline"
            disabled={saving}
            onClick={() => {
              useDrafts.getState().drop(draftKey(workspaceId, path));
              passFocus();
            }}
          >
            {t("files.onDisk.takeTheirs")}
          </Button>
          {onCompare && (
            <Button size="xs" variant="ghost" onClick={onCompare}>
              {t("files.onDisk.compare")}
            </Button>
          )}
        </>
      }
    >
      <span className="font-medium text-strong">{t("files.onDisk.says")}</span>{" "}
      {t(deleted ? "files.onDisk.deleted" : "files.onDisk.changed")}
    </Bar>
  );
}

/** The editor under an optional bar, filling the tab. */
export function Framed({ bar, children }: { bar: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      {bar}
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}

/** A strip above the editor: a note, and what can be done about it. */
function Bar({
  icon,
  label,
  actions,
  children,
}: {
  icon: ReactNode;
  /** Names the bar for a screen reader when it offers a choice. */
  label?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      role={label ? "group" : undefined}
      aria-label={label}
      className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border bg-card px-3 py-1.5 text-row text-muted-foreground"
    >
      <p className="flex min-w-0 flex-1 items-center gap-2">
        {icon}
        <span>{children}</span>
      </p>
      {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
    </div>
  );
}

/** The tab of a file that isn't on disk: it stays until closed, and shows the file again if it comes back. */
export function DeletedFile({ kind, path }: { kind: FileKind; path: string }) {
  const api = useDockApi((state) => state.api);
  return (
    <div className="flex flex-col items-start gap-3 p-4">
      <p className="text-row text-muted-foreground">
        <Filled text={t("files.deleted", { path: slot })}>
          <span className="font-mono text-strong line-through">{path}</span>
        </Filled>
      </p>
      {api && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => api.getPanel(panelId({ kind, path }))?.api.close()}
        >
          {t("files.closeTab")}
        </Button>
      )}
    </div>
  );
}
