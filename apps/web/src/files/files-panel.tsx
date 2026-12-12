// The Files panel (plan phase 8, docs/decisions/ui-and-editor.md, The file
// tree): the checkout's files in `@pierre/trees`. A click opens a file in a
// preview tab, a double-click keeps it; Enter opens the focused file, and
// typing searches by name. Its header collapses the tree and reveals the
// active file. Moves inside the tree are refused until files can be changed
// from it.

import type { CheckoutRef } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import type { FileTreeDirectoryHandle, FileTreeItemHandle } from "@pierre/trees";
import { FileTree as TreeView, useFileTree as useTreeModel } from "@pierre/trees/react";
import { ChevronsDownUp, LocateFixed, Search } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { useProjects } from "../projects/projects-query.ts";
import { useWorkspace } from "../workspaces/workspaces-query.ts";
import { tabParams } from "../workbench/panel-kinds.ts";
import { useActiveTab, useWorkbenchPlace } from "../workbench/place.ts";
import { useTabOpener } from "../workbench/tab-opener.ts";
import { checkoutKey, checkoutOf, useFileTree } from "./files-query.ts";

export function FilesPanel() {
  const place = useWorkbenchPlace();
  const checkout = checkoutOf(place);
  return (
    // No landmark of its own: dockview's group region already carries the panel's title.
    <div className="flex h-full min-h-0 flex-col bg-sidebar">
      {checkout ? (
        <CheckoutFiles key={checkoutKey(checkout)} checkout={checkout} />
      ) : (
        <Note>Choose a Workspace or a Project to see its files.</Note>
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
    workspace?.state === "open" ||
    workspace?.state === "setup-failed";
  const tree = useFileTree(readable ? checkout : null);
  const name = "workspaceId" in checkout ? workspace?.title : project?.name;

  if (!readable) {
    return <Note>The files show once the Workspace's Worktree is ready.</Note>;
  }
  if (tree.isPending) {
    return <Note busy>Loading files…</Note>;
  }
  if (tree.isError) {
    return <Note>The files couldn't be read. {tree.error.message}</Note>;
  }
  return <Tree name={name ?? "Files"} paths={tree.data.paths} />;
}

function Tree({ name, paths }: { name: string; paths: readonly string[] }) {
  const openTab = useTabOpener();
  const activeTab = useActiveTab();
  const active = activeTab ? tabParams(activeTab) : undefined;
  const activePath = active?.kind === "file" ? active.path : undefined;
  const host = useRef<HTMLDivElement>(null);

  // The tree keeps the callbacks it was made with; they call the latest opener.
  const opener = useRef(openTab);
  useEffect(() => {
    opener.current = openTab;
  });

  const { model } = useTreeModel({
    paths,
    search: true,
    flattenEmptyDirectories: true,
    initialExpansion: "closed",
    labels: { searchPlaceholder: "Find a file by name" },
    // Moves inside the tree wait for file changes from the tree (a later step).
    dragAndDrop: { canDrop: () => false },
    // Enter on a search match selects it: that opens it, as a click does.
    onSelectionChange: (selected) => {
      const [path] = selected;
      if (selected.length === 1 && path && model.getItem(path)?.isDirectory() === false) {
        opener.current({ kind: "file", path, preview: true });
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

  // A click (or Enter, which clicks the focused row) previews a file; a double-click keeps it.
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const onClick = (event: Event) => {
      const path = filePathOf(event);
      if (path) opener.current({ kind: "file", path, preview: true });
    };
    const onDoubleClick = (event: Event) => {
      const path = filePathOf(event);
      if (path) opener.current({ kind: "file", path });
    };
    element.addEventListener("click", onClick);
    element.addEventListener("dblclick", onDoubleClick);
    return () => {
      element.removeEventListener("click", onClick);
      element.removeEventListener("dblclick", onDoubleClick);
    };
  }, []);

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
      <div className="flex h-8 shrink-0 items-center gap-0.5 pr-2 pl-4">
        <h2 className="min-w-0 flex-1 truncate text-2xs font-semibold tracking-wide text-muted-foreground uppercase">
          {name}
        </h2>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Find a file"
          onClick={() => model.openSearch()}
        >
          <Search />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Reveal the active file"
          disabled={!activePath || !paths.includes(activePath)}
          onClick={reveal}
        >
          <LocateFixed />
        </Button>
        <Button variant="ghost" size="icon-xs" aria-label="Collapse all" onClick={collapseAll}>
          <ChevronsDownUp />
        </Button>
      </div>
      {/* Clicks from inside the tree's shadow root reach this wrapper, retargeted. */}
      <div ref={host} className="flex min-h-0 flex-1 flex-col">
        <TreeView model={model} className="block min-h-0 flex-1" />
      </div>
    </>
  );
}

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

function Note({ children, busy }: { children: ReactNode; busy?: boolean }) {
  return (
    <p aria-busy={busy || undefined} className="p-4 text-row text-muted-foreground">
      {children}
    </p>
  );
}
