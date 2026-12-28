import type { Session, Workspace } from "@loom/contract";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { sampleSessions, sampleWorkspaceChats, sampleWorkspaceId } from "../chats/chat-samples.ts";
import { useComposerStore } from "../chats/composer-store.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { useDrafts } from "../files/drafts.ts";
import { seedCheckoutFiles } from "../files/file-samples.ts";
import { mixedStatus, seedGit } from "../git/git-samples.ts";
import { seedWorkspaceStream, workspacesQuery } from "../workspaces/workspaces-query.ts";
import { layoutQueryKey } from "./layout-query.ts";

// Code on a phone (docs/STYLEGUIDE.md, Small screens): no docking, one panel at
// a time, and the switcher at the bottom. Every story checks that the place
// fits the phone's width.

/** The Workspace's one chat, idle: its composer takes context. */
const chat = sampleWorkspaceChats[1] as Session;

const workspace: Workspace = {
  id: sampleWorkspaceId,
  projectId: "loom",
  title: "Make Loom fit a phone",
  state: "open",
  worktree: {
    path: "D:\\loom-worktrees\\loom\\make-loom-fit-a-phone",
    branch: "loom/make-loom-fit-a-phone",
    baseBranch: "main",
    branchKept: null,
    notes: [],
  },
  sessionId: chat.id,
  setup: null,
  check: null,
  landing: null,
  source: null,
  lastError: null,
  createdAt: 0,
  updatedAt: 0,
};

const resetComposers = () =>
  useComposerStore.setState({ words: {}, chips: {}, waiting: [], agentComposer: null });

const meta = preview.meta({
  tags: ["ai-generated"],
  parameters: { layout: "fullscreen" },
  globals: { viewport: { value: "phone" } },
  beforeEach: () => {
    useDrafts.setState({ drafts: {} });
    resetComposers();
    const unseed = seedWorkspaceStream({
      workspace,
      output: { setup: "", check: "" },
      sessions: [chat],
    });
    return () => {
      unseed();
      useDrafts.setState({ drafts: {} });
      resetComposers();
    };
  },
});

/** The Workspace, its chat and its files, from the cache. */
const withWorkspace = seeded((queryClient) => {
  queryClient.setQueryData(workspacesQuery.queryKey, [workspace]);
  queryClient.setQueryData(layoutQueryKey(workspace.id), null);
  queryClient.setQueryData(sessionsQuery.queryKey, [chat, ...sampleSessions]);
  seedCheckoutFiles(queryClient, { workspaceId: workspace.id });
});

const at = (search = "") => appAt(`/projects/loom/workspaces/${workspace.id}/code${search}`);

const slow = { timeout: 5000 };

/** The switcher's buttons, by what they show. */
function switcher(canvasElement: HTMLElement) {
  return within(within(canvasElement).getByRole("navigation", { name: "Panels" }));
}

/** Waits until `name` is the panel or tab the phone shows. */
async function showing(canvasElement: HTMLElement, name: string | RegExp) {
  await waitFor(
    () =>
      expect(switcher(canvasElement).getByRole("button", { name })).toHaveAttribute(
        "aria-current",
        "true",
      ),
    slow,
  );
}

/** The file tree inside its shadow root, once it has drawn its rows. */
async function treeIn(canvasElement: HTMLElement) {
  const host = await waitFor(() => {
    const found = canvasElement.querySelector("file-tree-container");
    if (!found?.shadowRoot?.querySelector('[role="treeitem"]')) throw new Error("No rows yet");
    return found;
  }, slow);
  return within(host.shadowRoot as unknown as HTMLElement);
}

/** Nothing on the page is wider than the phone: no sideways scroll. */
async function fits(canvasElement: HTMLElement) {
  const page = canvasElement.ownerDocument.documentElement;
  await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
}

/**
 * Code opens on its files: tapping one shows it as the tab, which the switcher
 * then offers by name. Back returns to Files.
 */
export const TheFiles = meta.story({
  ...at(),
  beforeEach: withWorkspace,
  play: async ({ canvas, canvasElement }) => {
    await showing(canvasElement, "Files");
    // The wide workbench's toggles aren't here; the switcher's buttons are a thumb's height.
    await expect(canvas.queryByRole("group", { name: "Areas" })).toBeNull();
    for (const button of switcher(canvasElement).getAllByRole("button")) {
      await expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    }
    const tree = await treeIn(canvasElement);
    await fits(canvasElement);

    await userEvent.click(tree.getByRole("treeitem", { name: "README.md" }));
    await showing(canvasElement, "README.md");
    await expect(canvas.getByRole("button", { name: "Tab menu" })).toBeVisible();
    await expect(canvasElement.querySelector("file-tree-container")).toBeNull();
    await fits(canvasElement);

    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await showing(canvasElement, "Files");
  },
});

/** Changes, from the URL: a changed file's row shows its diff as the tab. */
export const TheChanges = meta.story({
  ...at("?panel=changes"),
  beforeEach: seeded((queryClient) => {
    queryClient.setQueryData(workspacesQuery.queryKey, [workspace]);
    queryClient.setQueryData(layoutQueryKey(workspace.id), null);
    queryClient.setQueryData(sessionsQuery.queryKey, [chat, ...sampleSessions]);
    seedCheckoutFiles(queryClient, { workspaceId: workspace.id });
    seedGit(queryClient, workspace.id, mixedStatus);
  }),
  play: async ({ canvas, canvasElement }) => {
    await showing(canvasElement, "Changes");
    const row = await canvas.findByRole("button", { name: /^README\.md modified/ }, slow);
    await fits(canvasElement);

    await userEvent.click(row);
    await showing(canvasElement, "README.md · Diff");
    // Once Monaco has drawn both sides and named them.
    await waitFor(() => {
      const sides = canvasElement.querySelectorAll(".native-edit-context");
      expect(sides).toHaveLength(2);
      for (const side of sides) expect(side.getAttribute("aria-label")).not.toBe("");
    }, slow);
    // The hunk's bar comes once Monaco has computed the diff, after both sides.
    await canvas.findByRole("button", { name: /^Stage hunk/ }, slow);
    await fits(canvasElement);
  },
});

/**
 * A tab, from the URL, under a bar with its path and its menu. "Add to agent
 * context" opens the Workspace's chat, with the file as a chip on its composer.
 */
export const ATab = meta.story({
  ...at("?tab=file:src/app.ts"),
  beforeEach: withWorkspace,
  play: async ({ canvas, canvasElement }) => {
    await showing(canvasElement, "app.ts");
    await expect(await canvas.findByText("src/app.ts", {}, slow)).toBeVisible();
    await fits(canvasElement);

    await userEvent.click(canvas.getByRole("button", { name: "Tab menu" }));
    await userEvent.click(
      await within(canvasElement.ownerDocument.body).findByRole("menuitem", {
        name: "Add to agent context",
      }),
    );
    const context = await canvas.findByRole("list", { name: "Context" }, slow);
    await expect(context).toHaveTextContent("app.ts");
    await expect(canvas.getByRole("heading", { name: workspace.title, level: 1 })).toBeVisible();
    await fits(canvasElement);
    // The tab is one step back.
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await showing(canvasElement, "app.ts");
  },
});

/** Closing the tab from its menu: the switcher no longer offers it, and the files show. */
export const ClosingATab = meta.story({
  ...at("?tab=file:src/app.ts"),
  beforeEach: withWorkspace,
  play: async ({ canvas, canvasElement }) => {
    await showing(canvasElement, "app.ts");
    await userEvent.click(canvas.getByRole("button", { name: "Tab menu" }));
    await userEvent.click(
      await within(canvasElement.ownerDocument.body).findByRole("menuitem", { name: "Close tab" }),
    );
    await showing(canvasElement, "Files");
    await expect(switcher(canvasElement).queryByRole("button", { name: "app.ts" })).toBeNull();
  },
});
