import type { ReactNode } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import preview from "../../.storybook/preview.tsx";
import type { Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import {
  ActiveTabContext,
  nowhere,
  WorkbenchPlaceContext,
  type WorkbenchPlace,
} from "../workbench/place.ts";
import { TabOpenerContext } from "../workbench/tab-opener.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { useComposerStore } from "../chats/composer-store.ts";
import { mixedStatus, seedGit } from "../git/git-samples.ts";
import { loomPathType } from "../workbench/drops.ts";
import { seedCheckoutFiles } from "./file-samples.ts";
import { FilesPanel } from "./files-panel.tsx";

/** What the panel asks the workbench to open. */
const openTab = fn();

interface Where {
  place?: WorkbenchPlace;
  activeTab?: string;
  /** The Workspaces the cache holds, when the story needs some. */
  workspaces?: Workspace[];
}

/** The panel in the left area's width, at a place, with the URL's active tab. */
function at({ place = nowhere, activeTab, workspaces }: Where) {
  return {
    decorators: [
      (Story: () => ReactNode, context: { loaded: Record<string, unknown> }) => {
        if (workspaces) {
          const queryClient = context.loaded.queryClient as QueryClient;
          queryClient.setQueryData(workspacesQuery.queryKey, workspaces);
        }
        return (
          <WorkbenchPlaceContext value={place}>
            <ActiveTabContext value={activeTab}>
              <TabOpenerContext value={openTab}>
                <div className="h-[560px] w-[280px]">
                  <Story />
                </div>
              </TabOpenerContext>
            </ActiveTabContext>
          </WorkbenchPlaceContext>
        );
      },
    ],
  };
}

const loom: WorkbenchPlace = { projectId: "loom", workspaceId: null, threadId: null };

const meta = preview.meta({
  component: FilesPanel,
  tags: ["ai-generated"],
  beforeEach: () => {
    openTab.mockClear();
  },
});

/** The tree inside its shadow root, once it has drawn its rows. */
async function treeIn(canvasElement: HTMLElement) {
  const host = await waitFor(
    () => {
      const found = canvasElement.querySelector("file-tree-container");
      if (!found?.shadowRoot?.querySelector('[role="treeitem"]')) throw new Error("No rows yet");
      return found;
    },
    { timeout: 5000 },
  );
  return within(host.shadowRoot as unknown as HTMLElement);
}

/** Nothing chosen yet: the panel says how to get files. */
export const Nowhere = meta.story({
  ...at({}),
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/Choose a Workspace or a Project/)).toBeVisible();
  },
});

/** A Project's main checkout: its name above the tree; a click previews a file, a double-click keeps it. */
export const AProjectsFiles = meta.story({
  ...at({ place: loom }),
  play: async ({ canvas, canvasElement }) => {
    await expect(canvas.getByRole("heading", { name: "loom-reimagined" })).toBeVisible();
    const tree = await treeIn(canvasElement);
    await expect(tree.getByRole("tree")).toBeVisible();
    await userEvent.click(tree.getByRole("treeitem", { name: "README.md" }));
    // Markdown opens rendered, in a markdown tab.
    await expect(openTab).toHaveBeenLastCalledWith({
      kind: "markdown",
      path: "README.md",
      preview: true,
    });
    await userEvent.dblClick(tree.getByRole("treeitem", { name: "README.md" }));
    await expect(openTab).toHaveBeenLastCalledWith({ kind: "markdown", path: "README.md" });
  },
});

/** The tree pattern: arrows move and open folders, Enter opens the focused file. */
export const FromTheKeyboard = meta.story({
  ...at({ place: loom }),
  play: async ({ canvasElement }) => {
    const tree = await treeIn(canvasElement);
    // A click on a folder opens it and gives it the focus; nothing opens in a tab.
    await userEvent.click(tree.getByRole("treeitem", { name: "src" }));
    const src = () => tree.getByRole("treeitem", { name: "src" });
    await waitFor(() => expect(src()).toHaveAttribute("aria-expanded", "true"));
    await userEvent.keyboard("{ArrowLeft}");
    await waitFor(() => expect(src()).toHaveAttribute("aria-expanded", "false"));
    await userEvent.keyboard("{ArrowRight}");
    await waitFor(() => expect(src()).toHaveAttribute("aria-expanded", "true"));
    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() =>
      expect(tree.getByRole("treeitem", { name: "app.ts" })).toHaveAttribute("tabindex", "0"),
    );
    await userEvent.keyboard("{Enter}");
    await expect(openTab).toHaveBeenLastCalledWith({
      kind: "file",
      path: "src/app.ts",
      preview: true,
    });
    await expect(openTab).not.toHaveBeenCalledWith(expect.objectContaining({ path: "src" }));
  },
});

/** Typing searches by name; Enter opens the match. */
export const FindingAFile = meta.story({
  ...at({ place: loom }),
  play: async ({ canvas, canvasElement }) => {
    const tree = await treeIn(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Find a file" }));
    const search = await tree.findByPlaceholderText("Find a file by name");
    // The focus is inside the tree's shadow root: the document sees only its host.
    await waitFor(() => expect((search.getRootNode() as ShadowRoot).activeElement).toBe(search));
    await userEvent.keyboard("count-lines");
    await expect(await tree.findByRole("treeitem", { name: "count-lines.ts" })).toBeVisible();
    await userEvent.keyboard("{Enter}");
    await expect(openTab).toHaveBeenLastCalledWith({
      kind: "file",
      path: "src/count-lines.ts",
      preview: true,
    });
  },
});

/**
 * While searching, Down and Up go to the next and the previous match (the
 * tree's own keys); Enter opens the one they are on.
 */
export const NextAndPreviousMatch = meta.story({
  ...at({ place: loom }),
  play: async ({ canvas, canvasElement }) => {
    const tree = await treeIn(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Find a file" }));
    const search = await tree.findByPlaceholderText("Find a file by name");
    const root = search.getRootNode() as ShadowRoot;
    await waitFor(() => expect(root.activeElement).toBe(search));
    /** The match the search is on: the row the tree marks as focused. */
    const onMatch = () =>
      root.querySelector('[data-item-focused="true"]')?.getAttribute("data-item-path") ?? null;
    await userEvent.keyboard(".ts");
    await waitFor(() => expect(onMatch()).toMatch(/\.tsx?$/));
    const first = onMatch();
    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(onMatch()).not.toBe(first));
    const next = onMatch();
    await expect(next).toMatch(/\.tsx?$/);
    await userEvent.keyboard("{ArrowUp}");
    await waitFor(() => expect(onMatch()).toBe(first));
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await expect(openTab).toHaveBeenLastCalledWith({ kind: "file", path: next, preview: true });
  },
});

/** The header reveals the active file, opening its folders, and collapses them all again. */
export const RevealAndCollapse = meta.story({
  ...at({ place: loom, activeTab: "file:docs/decisions/ui-and-editor.md" }),
  play: async ({ canvas, canvasElement }) => {
    const tree = await treeIn(canvasElement);
    await expect(tree.queryByRole("treeitem", { name: "ui-and-editor.md" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Reveal the active file" }));
    const file = await tree.findByRole("treeitem", { name: "ui-and-editor.md" });
    await waitFor(() => expect(file).toHaveAttribute("tabindex", "0"));
    await userEvent.click(canvas.getByRole("button", { name: "Collapse all" }));
    await waitFor(() =>
      expect(tree.queryByRole("treeitem", { name: "ui-and-editor.md" })).toBeNull(),
    );
  },
});

/** Without an active file there is nothing to reveal. */
export const NothingToReveal = meta.story({
  ...at({ place: loom }),
  play: async ({ canvas, canvasElement }) => {
    await treeIn(canvasElement);
    await expect(canvas.getByRole("button", { name: "Reveal the active file" })).toBeDisabled();
  },
});

const settingUp: Workspace = {
  id: "0a9b8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d",
  projectId: "loom",
  title: "Rename the Chat page",
  state: "setting-up",
  worktree: null,
  sessionId: null,
  setup: null,
  check: null,
  landing: null,
  source: null,
  lastError: null,
  createdAt: 2,
  updatedAt: 2,
};

/** A Workspace still setting up has no files to show yet. */
export const WorktreeNotReady = meta.story({
  ...at({
    place: { projectId: "loom", workspaceId: settingUp.id, threadId: null },
    workspaces: [settingUp],
  }),
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/once the Workspace's Worktree is ready/)).toBeVisible();
  },
});

/** The tree inside its shadow root, as elements: a row by its path. */
async function rowOf(canvasElement: HTMLElement, path: string): Promise<HTMLElement> {
  await treeIn(canvasElement);
  const row = canvasElement
    .querySelector("file-tree-container")
    ?.shadowRoot?.querySelector<HTMLElement>(`[data-item-path="${path}"]`);
  if (!row) throw new Error(`No row for ${path}`);
  return row;
}

/** Right-clicks a row, as the pointer does inside the tree's shadow root; answers the menu. */
async function menuOf(canvasElement: HTMLElement, path: string) {
  const row = await rowOf(canvasElement, path);
  const box = row.getBoundingClientRect();
  row.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      composed: true,
      button: 2,
      clientX: box.left + 10,
      clientY: box.top + 5,
    }),
  );
  return within(canvasElement.ownerDocument.body).findByRole("menu");
}

/** Starts a drag on a row and ends it where it began, so the tree leaves its drag state. */
function dragOnce(row: Element, dataTransfer: DataTransfer) {
  for (const type of ["dragstart", "dragend"]) {
    row.dispatchEvent(new DragEvent(type, { bubbles: true, composed: true, dataTransfer }));
  }
}

/**
 * A file dragged from the tree carries its path as Loom's type, so the
 * layout and the composer take it; a folder's drag carries none.
 */
export const DraggingAFile = meta.story({
  ...at({ place: loom }),
  play: async ({ canvasElement }) => {
    const file = new DataTransfer();
    dragOnce(await rowOf(canvasElement, "README.md"), file);
    await expect(file.getData(loomPathType)).toBe("README.md");

    const folder = new DataTransfer();
    const folderRow = canvasElement
      .querySelector("file-tree-container")
      ?.shadowRoot?.querySelector('[data-item-type="folder"]');
    await expect(folderRow).toBeTruthy();
    dragOnce(folderRow!, folder);
    await expect(folder.types).not.toContain(loomPathType);
  },
});

/**
 * A file's menu: Open keeps its tab; View diff is withheld in a main
 * checkout, which has no changes; Add to agent context waits for the Agent
 * panel's composer when none shows.
 */
export const AFilesMenu = meta.story({
  ...at({ place: loom }),
  beforeEach: () => {
    useComposerStore.setState({ chips: {}, waiting: [], agentComposer: null });
    return () => useComposerStore.setState({ chips: {}, waiting: [], agentComposer: null });
  },
  play: async ({ canvasElement }) => {
    let menu = await menuOf(canvasElement, "README.md");
    await expect(menu).toHaveAccessibleName("README.md menu");
    await expect(within(menu).getByRole("menuitem", { name: "View diff" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    // Without the docked workbench there is no side to open to.
    await expect(within(menu).queryByRole("menuitem", { name: "Open to the side" })).toBeNull();
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Open" }));
    await expect(openTab).toHaveBeenCalledWith({ kind: "markdown", path: "README.md" });

    menu = await menuOf(canvasElement, "README.md");
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Add to agent context" }));
    await expect(useComposerStore.getState().waiting).toEqual([
      { kind: "file", path: "README.md" },
    ]);
  },
});

/**
 * By key, the focused file does what dragging it does: Alt Shift A adds it
 * to the agent's context (Mod Enter opens it to the side in the docked
 * workbench).
 */
export const ByKeyLikeADrag = meta.story({
  decorators: [...at({ place: loom }).decorators, withKeyboardShortcuts],
  beforeEach: () => {
    useComposerStore.setState({ chips: {}, waiting: [], agentComposer: null });
    return () => useComposerStore.setState({ chips: {}, waiting: [], agentComposer: null });
  },
  play: async ({ canvasElement }) => {
    const row = await rowOf(canvasElement, "README.md");
    row.focus();
    await waitFor(() => expect((row.getRootNode() as ShadowRoot).activeElement).toBe(row));
    await userEvent.keyboard("{Alt>}{Shift>}A{/Shift}{/Alt}");
    await expect(useComposerStore.getState().waiting).toEqual([
      { kind: "file", path: "README.md" },
    ]);
  },
});

const open: Workspace = {
  ...settingUp,
  id: "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a",
  title: "Count lines faster",
  state: "open",
  worktree: {
    path: "D:\\loom-worktrees\\loom\\count-lines-faster",
    branch: "loom/count-lines-faster",
    baseBranch: "main",
    branchKept: null,
    notes: [],
  },
};

/** In a Workspace, a changed file's menu opens its diff. */
export const AChangedFilesMenu = meta.story({
  ...at({
    place: { projectId: "loom", workspaceId: open.id, threadId: null },
    workspaces: [open],
  }),
  beforeEach: ({ loaded }) => {
    const queryClient = loaded.queryClient as QueryClient;
    seedCheckoutFiles(queryClient, { workspaceId: open.id });
    seedGit(queryClient, open.id, mixedStatus);
  },
  play: async ({ canvasElement }) => {
    const menu = await menuOf(canvasElement, "README.md");
    await userEvent.click(within(menu).getByRole("menuitem", { name: "View diff" }));
    await expect(openTab).toHaveBeenCalledWith({ kind: "diff", path: "README.md" });
  },
});
