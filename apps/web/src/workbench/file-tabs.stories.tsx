import type { PanelParams, Session, WorkbenchLayout, Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { sampleSessions } from "../chats/chat-samples.ts";
import { applyFileChanges } from "../files/file-events.ts";
import { sampleFilePaths, seedCheckoutFiles } from "../files/file-samples.ts";
import { routeTree } from "../routeTree.gen.ts";
import { seedWorkspaceStream, workspacesQuery } from "../workspaces/workspaces-query.ts";
import { layoutQueryKey } from "./layout-query.ts";
import { panelId, panelTitle } from "./panel-kinds.ts";

/**
 * File tabs in the whole workbench (plan phase 8): preview, kept and pinned
 * tabs, the tab menu, deep links and tabs that don't fit. The address is as
 * typed, not a route's typed id (see workbench.stories.tsx).
 */
function appAt(address: string) {
  return {
    parameters: {
      layout: "fullscreen" as const,
      tanstack: { router: { route: routeTree, path: address as "/" } },
    },
  };
}

const idle = sampleSessions[1] as Session;

const busy: Workspace = {
  id: "6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e6f",
  projectId: "loom",
  title: "Make the checkout faster",
  state: "open",
  worktree: {
    path: "D:\\loom-worktrees\\loom\\make-the-checkout-faster",
    branch: "loom/make-the-checkout-faster",
    baseBranch: "main",
    branchKept: null,
    notes: [],
  },
  sessionId: idle.id,
  setup: null,
  check: null,
  landing: null,
  lastError: null,
  createdAt: 1,
  updatedAt: 1,
};

const meta = preview.meta({
  tags: ["ai-generated"],
  beforeEach: () => seedWorkspaceStream({ workspace: busy, output: { setup: "", check: "" } }),
});

const slow = { timeout: 5000 };

/** The Files panel's tree, inside its shadow root, once it has drawn its rows. */
async function filesTree(canvasElement: HTMLElement) {
  const host = await waitFor(() => {
    const found = canvasElement.querySelector("file-tree-container");
    if (!found?.shadowRoot?.querySelector('[role="treeitem"]')) throw new Error("No rows yet");
    return found;
  }, slow);
  return within(host.shadowRoot as unknown as HTMLElement);
}

/** The face of the tab named `name`: what the person clicks, and where its title is. */
async function tabFace(canvasElement: HTMLElement, name: string) {
  const tab = await within(canvasElement).findByRole("tab", { name }, slow);
  return within(tab).getByText(name);
}

/** Whether the tab's title is drawn in italic, as a preview tab's is. */
async function italic(canvasElement: HTMLElement, name: string): Promise<boolean> {
  return getComputedStyle(await tabFace(canvasElement, name)).fontStyle === "italic";
}

/** The names of the file tabs, in their order in the strip. */
function fileTabs(canvasElement: HTMLElement): string[] {
  const files = new Set(sampleFilePaths.map((path) => path.slice(path.lastIndexOf("/") + 1)));
  return within(canvasElement)
    .getAllByRole("tab")
    .map((tab) => tab.getAttribute("aria-label") ?? "")
    .filter((name) => files.has(name));
}

/** Opens the tab menu of `name` with a right-click, and picks `item`. */
async function fromTabMenu(canvasElement: HTMLElement, name: string, item: string) {
  await userEvent.pointer({ keys: "[MouseRight]", target: await tabFace(canvasElement, name) });
  const menu = await within(canvasElement.ownerDocument.body).findByRole("menu");
  await userEvent.click(within(menu).getByRole("menuitem", { name: item }));
}

/** A single click previews a file in an italic tab; the next preview takes its place. */
export const PreviewTabs = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvasElement }) => {
    const tree = await filesTree(canvasElement);
    await userEvent.click(tree.getByRole("treeitem", { name: "README.md" }));
    await expect(await italic(canvasElement, "README.md")).toBe(true);
    await userEvent.click(tree.getByRole("treeitem", { name: "package.json" }));
    await expect(await italic(canvasElement, "package.json")).toBe(true);
    await waitFor(() => expect(fileTabs(canvasElement)).toEqual(["package.json"]));
  },
});

/** Double-clicking a preview tab keeps it: the next preview opens beside it. */
export const KeepingATab = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvasElement }) => {
    const tree = await filesTree(canvasElement);
    await userEvent.click(tree.getByRole("treeitem", { name: "README.md" }));
    await userEvent.dblClick(await tabFace(canvasElement, "README.md"));
    await waitFor(async () => expect(await italic(canvasElement, "README.md")).toBe(false));
    await userEvent.click(tree.getByRole("treeitem", { name: "package.json" }));
    await waitFor(() => expect(fileTabs(canvasElement)).toEqual(["README.md", "package.json"]));
    await expect(await italic(canvasElement, "package.json")).toBe(true);
  },
});

/** Pinning from the tab menu moves the tab to the front; the menu then offers to unpin it. */
export const PinningATab = meta.story({
  ...appAt("/projects/loom?tab=file:README.md"),
  play: async ({ canvasElement }) => {
    const tree = await filesTree(canvasElement);
    await userEvent.dblClick(tree.getByRole("treeitem", { name: "package.json" }));
    await waitFor(() => expect(fileTabs(canvasElement)).toEqual(["README.md", "package.json"]));
    await fromTabMenu(canvasElement, "package.json", "Pin tab");
    await waitFor(() => expect(fileTabs(canvasElement)).toEqual(["package.json", "README.md"]));
    await userEvent.pointer({
      keys: "[MouseRight]",
      target: await tabFace(canvasElement, "package.json"),
    });
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByRole("menuitem", { name: "Unpin tab" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
  },
});

/** The tab menu closes the tabs to the right, or every other tab but the pinned ones. */
export const ClosingFromTheTabMenu = meta.story({
  ...appAt("/projects/loom?tab=file:README.md"),
  play: async ({ canvasElement }) => {
    const tree = await filesTree(canvasElement);
    await userEvent.dblClick(tree.getByRole("treeitem", { name: "package.json" }));
    await userEvent.dblClick(tree.getByRole("treeitem", { name: ".gitignore" }));
    await waitFor(() =>
      expect(fileTabs(canvasElement)).toEqual(["README.md", "package.json", ".gitignore"]),
    );
    await fromTabMenu(canvasElement, "README.md", "Close to the right");
    await waitFor(() => expect(fileTabs(canvasElement)).toEqual(["README.md"]));

    await userEvent.dblClick(tree.getByRole("treeitem", { name: "package.json" }));
    await userEvent.dblClick(tree.getByRole("treeitem", { name: ".gitignore" }));
    await fromTabMenu(canvasElement, "README.md", "Pin tab");
    await fromTabMenu(canvasElement, ".gitignore", "Close others");
    await waitFor(() => expect(fileTabs(canvasElement)).toEqual(["README.md", ".gitignore"]));
  },
});

/** A link naming a file that isn't in the layout opens it in the main group, read-only. */
export const ADeepLinkToAFile = meta.story({
  ...appAt("/projects/loom?tab=file:src/count-lines.ts"),
  play: async ({ canvas, canvasElement }) => {
    await expect(
      await canvas.findByRole("tab", { name: "count-lines.ts", selected: true }, slow),
    ).toBeVisible();
    await expect(await italic(canvasElement, "count-lines.ts")).toBe(false);
    await waitFor(() => {
      const editor = canvasElement.querySelector('[data-code-surface="file-view"]');
      expect(editor).toHaveAttribute("aria-busy", "false");
    }, slow);
  },
});

/** A binary file's tab says why it shows nothing. */
export const ABinaryFile = meta.story({
  ...appAt("/projects/loom?tab=file:logo.png"),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText(/logo.png is a binary file/, undefined, slow),
    ).toBeVisible();
  },
});

/** A Workspace whose stored layout has more tabs than its group can show. */
function crowdedLayout(): WorkbenchLayout {
  const tabs: PanelParams[] = sampleFilePaths.map((path) => ({ kind: "file", path }));
  const panels: WorkbenchLayout["dockview"]["panels"] = {};
  for (const params of [
    { kind: "workspaces" } as PanelParams,
    ...tabs,
    { kind: "agent" } as PanelParams,
  ]) {
    const id = panelId(params);
    panels[id] = { id, contentComponent: params.kind, title: panelTitle(params), params };
  }
  return {
    dockview: {
      grid: {
        root: {
          type: "branch",
          size: 700,
          data: [
            {
              type: "leaf",
              size: 260,
              data: { id: "1", views: ["workspaces"], activeView: "workspaces", hideHeader: true },
            },
            {
              type: "leaf",
              size: 540,
              data: {
                id: "main",
                views: tabs.map(panelId),
                activeView: panelId(tabs[0]!),
              },
            },
            { type: "leaf", size: 400, data: { id: "3", views: ["agent"], activeView: "agent" } },
          ],
        },
        width: 1200,
        height: 700,
        orientation: "HORIZONTAL",
      },
      panels,
      activeGroup: "main",
    },
  };
}

function withCrowdedWorkspace(
  Story: () => ReactNode,
  context: { loaded: Record<string, unknown> },
) {
  const queryClient = context.loaded.queryClient as QueryClient;
  queryClient.setQueryData(workspacesQuery.queryKey, [busy]);
  queryClient.setQueryData(layoutQueryKey(busy.id), crowdedLayout());
  seedCheckoutFiles(queryClient, { workspaceId: busy.id });
  return <Story />;
}

/** Tabs that don't fit go into the group's overflow list, which still reaches each of them. */
export const TabsThatDontFit = meta.story({
  ...appAt(`/projects/loom/workspaces/${busy.id}`),
  decorators: [withCrowdedWorkspace],
  play: async ({ canvasElement }) => {
    await within(canvasElement).findByRole("tab", { name: ".gitignore" }, slow);
    const overflow = await waitFor(() => {
      const found = canvasElement.querySelector<HTMLElement>(".dv-tabs-overflow-dropdown-root");
      if (!found) throw new Error("No overflow list yet");
      return found;
    }, slow);
    await userEvent.click(overflow);
    await waitFor(() =>
      expect(
        canvasElement.ownerDocument.querySelector(".dv-tabs-overflow-container"),
      ).toBeVisible(),
    );
  },
});

/** The Workspace with the default layout and the sample files, one of them already deleted on disk. */
function withWorkspaceFiles(deleted: string[]) {
  return (Story: () => ReactNode, context: { loaded: Record<string, unknown> }) => {
    const queryClient = context.loaded.queryClient as QueryClient;
    queryClient.setQueryData(workspacesQuery.queryKey, [busy]);
    queryClient.setQueryData(layoutQueryKey(busy.id), null);
    seedCheckoutFiles(queryClient, { workspaceId: busy.id });
    const changes = deleted.map((path) => ({ kind: "deleted" as const, path }));
    if (changes.length > 0) applyFileChanges(queryClient, { workspaceId: busy.id }, changes);
    return <Story />;
  };
}

/** A tab whose file isn't on disk stays open and says so, with a way to close it. */
export const ADeletedFile = meta.story({
  ...appAt(`/projects/loom/workspaces/${busy.id}?tab=file:src/app.ts`),
  decorators: [withWorkspaceFiles(["src/app.ts"])],
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/was deleted/, undefined, slow)).toHaveTextContent(
      "src/app.ts was deleted. If it comes back, it shows here again.",
    );
    await expect(canvas.getByRole("tab", { name: "app.ts", selected: true })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Close the tab" })).toBeVisible();
  },
});

/**
 * The Worktree's watcher reports the open file deleted: the tab stays and says
 * so, the tree drops the file, and Close the tab closes it.
 */
export const DeletedWhileOpen = meta.story({
  ...appAt(`/projects/loom/workspaces/${busy.id}?tab=file:src/app.ts`),
  decorators: [withWorkspaceFiles([])],
  play: async ({ canvas, canvasElement, loaded }) => {
    await waitFor(() => {
      const editor = canvasElement.querySelector('[data-code-surface="file-view"]');
      expect(editor).toHaveAttribute("aria-busy", "false");
    }, slow);
    const tree = await filesTree(canvasElement);
    await userEvent.click(tree.getByRole("treeitem", { name: "src" }));
    await expect(await tree.findByRole("treeitem", { name: "app.ts" })).toBeVisible();

    // What the Workspace's stream delivers when the agent deletes the file.
    applyFileChanges(loaded.queryClient as QueryClient, { workspaceId: busy.id }, [
      { kind: "deleted", path: "src/app.ts" },
    ]);

    await expect(
      await canvas.findByText(/src\/app\.ts was deleted/, undefined, slow),
    ).toBeVisible();
    await expect(canvas.getByRole("tab", { name: "app.ts" })).toBeVisible();
    await waitFor(() => expect(tree.queryByRole("treeitem", { name: "app.ts" })).toBeNull());
    await userEvent.click(canvas.getByRole("button", { name: "Close the tab" }));
    await waitFor(() => expect(canvas.queryByRole("tab", { name: "app.ts" })).toBeNull());
  },
});
