// Files, in Code's right sidebar: the checkout's files in `@pierre/trees`. A click opens a
// file in a preview tab, a double-click keeps it; Enter opens the focused file,
// and typing searches by name. Its header collapses the tree and reveals the
// active file. Moves inside the tree are refused until files can be changed
// from it. A Workspace's files carry their git status: the tree draws M, U and
// A itself, and Loom adds ! for a conflict and a dot for a Draft, which it
// doesn't know. A file drags into the layout or onto the agent composer, and its
// menu does the same.

import {
  type GitFileStatus,
  workspaceActions,
  type CheckoutRef,
  type GitStatus,
} from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { useShownTheme } from "@loom/ui/lib/document-theme";
import { thumb, touchSized } from "@loom/ui/lib/touch";
import type { FileTreeDirectoryHandle, FileTreeItemHandle, GitStatusEntry } from "@pierre/trees";
import { FileTree as TreeView, useFileTree as useTreeModel } from "@pierre/trees/react";
import { useRouter } from "@tanstack/react-router";
import { ChevronsDownUp, LocateFixed, Search } from "lucide-react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@loom/ui/components/context-menu";
import { useEffect, useRef, useState } from "react";
import { chipOfPath } from "../chats/context-chips.ts";
import { withReason } from "../failure.ts";
import { gitBadgeOf, useGitStatus, type GitBadge } from "../git/git-query.ts";
import { useProjects } from "../projects/projects-query.ts";
import { useWorkspace } from "../workspaces/workspaces-query.ts";
import { addToAgentContext } from "../workbench/agent-context.ts";
import { copyFileLink } from "../workbench/file-link.ts";
import { useDockApi } from "../workbench/dock-api.ts";
import { openToTheSide } from "../workbench/docking.ts";
import { markPathDrag } from "../workbench/drops.ts";
import { fileTabOf, showsFile, tabParams } from "../workbench/panel-kinds.ts";
import { useActiveTab, useWorkbenchPlace } from "../workbench/place.ts";
import { useTabOpener } from "../workbench/tab-opener.ts";
import { useDraftPaths } from "./drafts.ts";
import { checkoutKey, checkoutOf, useFileTree } from "./files-query.ts";
import { Note } from "../shell/note.tsx";

export function FilesPanel() {
  const place = useWorkbenchPlace();
  const checkout = checkoutOf(place);
  return (
    <div className="flex h-full min-h-0 flex-col">
      {checkout ? (
        <CheckoutFiles key={checkoutKey(checkout)} checkout={checkout} />
      ) : (
        <Note>{t("files.tree.choose")}</Note>
      )}
    </div>
  );
}

function CheckoutFiles({ checkout }: { checkout: CheckoutRef }) {
  const workspace = useWorkspace("workspaceId" in checkout ? checkout.workspaceId : "");
  const project = useProjects()?.find(
    (candidate) => "projectId" in checkout && candidate.id === checkout.projectId,
  );
  // A Workspace's files can be read once its Worktree is ready, as the lifecycle says.
  const readable =
    !("workspaceId" in checkout) ||
    (workspace !== undefined && workspaceActions(workspace).changes.allowed);
  const tree = useFileTree(readable ? checkout : null);
  const { treeRow } = useShownTheme();
  const status = useGitStatus(readable && "workspaceId" in checkout ? checkout.workspaceId : null);
  const name = "workspaceId" in checkout ? workspace?.title : project?.name;

  if (!readable) {
    return <Note>{t("files.tree.notReady")}</Note>;
  }
  if (tree.isPending) {
    return <Note busy>{t("files.tree.loading")}</Note>;
  }
  if (tree.isError) {
    return <Note>{withReason(t("files.tree.failed"), tree.error)}</Note>;
  }
  return (
    <Tree
      // The tree takes its rows' height once, when it is made.
      key={treeRow}
      treeRow={treeRow}
      name={name ?? t("files.tree.files")}
      paths={tree.data.paths}
      status={status.data}
      workspaceId={"workspaceId" in checkout ? checkout.workspaceId : null}
    />
  );
}

function Tree({
  treeRow,
  name,
  paths,
  status,
  workspaceId,
}: {
  treeRow: number;
  name: string;
  paths: readonly string[];
  status: GitStatus | undefined;
  /** The Workspace the files are of, which have diffs and Drafts; null for a Project's own. */
  workspaceId: string | null;
}) {
  const openTab = useTabOpener();
  const activeTab = useActiveTab();
  const active = activeTab ? tabParams(activeTab) : undefined;
  const activePath = active && showsFile(active.kind) ? active.path : undefined;
  const host = useRef<HTMLDivElement>(null);

  // The tree keeps the callbacks it was made with; they call the latest opener.
  const opener = useRef(openTab);
  useEffect(() => {
    opener.current = openTab;
  });

  // The tree asks for a row's decoration as it draws it: the latest marks answer.
  const drafts = useDraftPaths(workspaceId);
  const marks = useRef(new Map<string, string>());

  const { model } = useTreeModel({
    paths,
    search: true,
    flattenEmptyDirectories: true,
    initialExpansion: "closed",
    // Its rows and its search field, as `h-row`: a thumb's size under touch.
    itemHeight: touchSized() ? thumb : treeRow,
    labels: treeLabels(),
    // Moves inside the tree wait for file changes from the tree (a later step).
    dragAndDrop: { canDrop: () => false },
    // The letter itself comes from `rowMarks`, as the tree's own do.
    renderRowDecoration: ({ item }) => {
      const title = marks.current.get(item.path);
      return title ? { text: "", title } : null;
    },
    unsafeCSS: rowMarks(),
    // Enter on a search match selects it: that opens it, as a click does.
    onSelectionChange: (selected) => {
      const [path] = selected;
      if (selected.length === 1 && path && model.getItem(path)?.isDirectory() === false) {
        opener.current({ ...fileTabOf(path), preview: true });
      }
    },
  });

  // A new tree from the server replaces the paths; what is expanded stays where it can.
  const shown = useRef(paths);
  useEffect(() => {
    if (shown.current === paths) return;
    shown.current = paths;
    model.resetPaths(paths);
  }, [model, paths]);

  // The rows' marks, redrawn as the status or the Drafts change.
  useEffect(() => {
    const conflicted = new Set(status?.conflicted.map((file) => file.path));
    marks.current = new Map(
      [...new Set([...conflicted, ...drafts])].map((path) => [
        path,
        [conflicted.has(path) && conflictTitle(), drafts.includes(path) && draftTitle()]
          .filter(Boolean)
          .join(" · "),
      ]),
    );
    model.setGitStatus(treeStatusOf(status));
  }, [model, status, drafts]);

  // A click (or Enter, which clicks the focused row) previews a file; a double-click keeps it.
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const onClick = (event: Event) => {
      const path = filePathOf(event);
      if (path) opener.current({ ...fileTabOf(path), preview: true });
    };
    const onDoubleClick = (event: Event) => {
      const path = filePathOf(event);
      if (path) opener.current(fileTabOf(path));
    };
    // A file's drag carries Loom's type beside the tree's own: dragstart crosses the
    // shadow boundary with the same dataTransfer.
    const onDragStart = (event: DragEvent) => {
      const path = filePathOf(event);
      if (path) markPathDrag(event, path);
    };
    element.addEventListener("click", onClick);
    element.addEventListener("dblclick", onDoubleClick);
    element.addEventListener("dragstart", onDragStart);
    return () => {
      element.removeEventListener("click", onClick);
      element.removeEventListener("dblclick", onDoubleClick);
      element.removeEventListener("dragstart", onDragStart);
    };
  }, []);

  // The file a menu was opened on; nothing opens one on a folder.
  const [menuPath, setMenuPath] = useState<string | null>(null);

  const collapseAll = () => {
    for (const folder of foldersOf(paths)) {
      const item = model.getItem(folder);
      if (isFolder(item) && item.isExpanded()) item.collapse();
    }
  };

  const reveal = () => {
    if (!activePath) return;
    for (const folder of foldersOf([activePath])) {
      const item = model.getItem(folder);
      if (isFolder(item) && !item.isExpanded()) item.expand();
    }
    model.scrollToPath(activePath, { focus: true, offset: "center" });
  };

  return (
    <>
      <div className="flex min-h-8 shrink-0 items-center gap-0.5 pr-2 pl-4">
        <h2 className="min-w-0 flex-1 truncate text-2xs font-medium text-muted-foreground">
          {name}
        </h2>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={t("files.tree.find")}
          onClick={() => model.openSearch()}
        >
          <Search />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={t("files.tree.reveal")}
          disabled={!activePath || !paths.includes(activePath)}
          onClick={reveal}
        >
          <LocateFixed />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={t("files.tree.collapse")}
          onClick={collapseAll}
        >
          <ChevronsDownUp />
        </Button>
      </div>
      <ContextMenu onOpenChange={(open) => !open && setMenuPath(null)}>
        <ContextMenuTrigger asChild>
          {/* Clicks from inside the tree's shadow root reach this wrapper, retargeted. */}
          <div
            ref={host}
            className="flex min-h-0 flex-1 flex-col"
            onContextMenu={(event) => {
              const path = filePathOf(event.nativeEvent);
              // A folder's row, or no row, has no menu.
              if (!path) event.preventDefault();
              else setMenuPath(path);
            }}
          >
            <TreeView model={model} className="block min-h-0 flex-1" />
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent
          aria-label={
            menuPath ? t("files.tree.menuOf", { name: nameOf(menuPath) }) : t("files.tree.menu")
          }
        >
          {menuPath && (
            <FileMenuItems
              path={menuPath}
              changed={workspaceId !== null && gitBadgeOf(status, menuPath) !== null}
            />
          )}
        </ContextMenuContent>
      </ContextMenu>
    </>
  );
}

/**
 * A tree file's menu: what dragging it does, by menu. Open keeps the tab; Open
 * to the side puts it in a new group beside the editor; View diff opens its
 * change; Add to agent context opens the checkout's chat with it as a chip on the composer.
 */
function FileMenuItems({ path, changed }: { path: string; changed: boolean }) {
  const openTab = useTabOpener();
  const api = useDockApi((state) => state.api);
  const router = useRouter();
  const place = useWorkbenchPlace();
  return (
    <>
      <ContextMenuItem onSelect={() => openTab(fileTabOf(path))}>
        {t("common.open")}
      </ContextMenuItem>
      {api && (
        <ContextMenuItem onSelect={() => openToTheSide(api, fileTabOf(path))}>
          {t("files.tree.toTheSide")}
        </ContextMenuItem>
      )}
      <ContextMenuItem disabled={!changed} onSelect={() => openTab({ kind: "diff", path })}>
        {t("files.tree.viewDiff")}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => copyFileLink(router, place, { path, lines: null })}>
        {t("shell.copyLink")}
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => addToAgentContext([chipOfPath(path)])}>
        {t("files.addToContext")}
      </ContextMenuItem>
    </>
  );
}

function nameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

const title = (status: GitFileStatus | "ignored") =>
  t("files.tree.gitStatus", { status: t(`git.status.${status}`) });

/** What the tree says itself, for a screen reader mostly. */
const treeLabels = (): NonNullable<Parameters<typeof useTreeModel>[0]["labels"]> => ({
  searchPlaceholder: t("files.tree.findByName"),
  contextMenuTrigger: t("files.tree.options"),
  containsGitStatusTitle: t("files.tree.hasChanges"),
  gitStatusTitles: {
    added: title("added"),
    deleted: title("deleted"),
    ignored: title("ignored"),
    modified: title("modified"),
    renamed: title("renamed"),
    untracked: title("untracked"),
  },
});

const conflictTitle = () => title("conflicted");
const draftTitle = () => t("files.draft.unsaved");

/**
 * The tree writes a status letter as text inside a row whose name is its
 * file alone, which axe's label-content-name-mismatch refuses: what shows
 * must be part of the name. Drawn by CSS instead, a letter isn't text: the
 * tree's own (by the row's `data-item-git-status`), and the conflict mark and
 * the Draft's dot, which Loom adds as an empty decoration. Colours are the tokens file-tree.css maps.
 */
const rowMarks = () => `
  [data-item-section="git"] > span { visibility: hidden; font-size: 0; }
  [data-item-section="git"] > span::after { visibility: visible; font-size: var(--trees-font-size); }
  [data-item-git-status="modified"] [data-item-section="git"] > span::after { content: "M"; }
  [data-item-git-status="added"] [data-item-section="git"] > span::after { content: "A"; }
  [data-item-git-status="untracked"] [data-item-section="git"] > span::after { content: "U"; }
  [data-item-section="decoration"] > span[title^="${conflictTitle()}"]::after {
    content: "!";
    color: var(--destructive);
    font-weight: 600;
  }
  [data-item-section="decoration"] > span[title$="${draftTitle()}"]::before {
    content: "";
    display: inline-block;
    width: 0.5rem;
    height: 0.5rem;
    margin-inline: 0.25rem;
    border-radius: 999px;
    background: var(--strong);
  }
`;

/**
 * The tree's own statuses, read from the letter a tab and Changes show (`gitBadgeOf`), so the three never disagree. A conflict is Loom's
 * decoration, not a status of the tree's.
 */
function treeStatusOf(status: GitStatus | undefined): GitStatusEntry[] {
  if (!status) return [];
  const paths = new Set([...status.staged, ...status.unstaged].map((file) => file.path));
  return [...paths].flatMap((path) => {
    const badge = gitBadgeOf(status, path);
    const each = badge ? treeStatuses[badge] : undefined;
    return each ? [{ path, status: each }] : [];
  });
}

const treeStatuses: Partial<Record<GitBadge, GitStatusEntry["status"]>> = {
  M: "modified",
  A: "added",
  U: "untracked",
};

/** The file a click or double-click landed on, if it landed on a file's row. */
function filePathOf(event: Event): string | undefined {
  for (const target of event.composedPath()) {
    if (!(target instanceof HTMLElement) || target.dataset.type !== "item") continue;
    return target.dataset.itemType === "file" ? target.dataset.itemPath : undefined;
  }
  return undefined;
}

function isFolder(item: FileTreeItemHandle | null): item is FileTreeDirectoryHandle {
  return item?.isDirectory() === true;
}

/** Every folder the paths lie in, outermost first. */
function foldersOf(paths: readonly string[]): string[] {
  const folders = new Set<string>();
  for (const path of paths) {
    let slash = path.indexOf("/");
    while (slash !== -1) {
      folders.add(path.slice(0, slash));
      slash = path.indexOf("/", slash + 1);
    }
  }
  return [...folders];
}
