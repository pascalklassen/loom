import type { Session, Workspace } from "@loom/contract";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { sampleSessions, sampleThreads, sampleWorkspaceId } from "../chats/chat-samples.ts";
import { useComposerStore } from "../chats/composer-store.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { useDrafts } from "../files/drafts.ts";
import { seedCheckoutFiles } from "../files/file-samples.ts";
import { mixedStatus, seedGit } from "../git/git-samples.ts";
import { seedWorkspaceStream, workspacesQuery } from "../workspaces/workspaces-query.ts";
import { layoutQueryKey } from "./layout-query.ts";

// The workbench on a phone (docs/STYLEGUIDE.md, Small screens): no docking, one
// panel at a time, and the switcher at the bottom. Every story checks that the
// place fits the phone's width.

/** The Workspace's one thread, idle: its composer takes context. */
const thread = sampleThreads[1] as Session;

const workspace: Workspace = {
  id: sampleWorkspaceId,
  projectId: "loom",
  title: "Make the thread view fit a phone",
  state: "open",
  worktree: {
    path: "D:\\loom-worktrees\\loom\\make-the-thread-view-fit-a-phone",
    branch: "loom/make-the-thread-view-fit-a-phone",
    baseBranch: "main",
    branchKept: null,
    notes: [],
  },
  sessionId: thread.id,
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
      sessions: [thread],
    });
    return () => {
      unseed();
      useDrafts.setState({ drafts: {} });
      resetComposers();
    };
  },
});

/** The Workspace, its thread and its files, from the cache. */
const withWorkspace = seeded((queryClient) => {
  queryClient.setQueryData(workspacesQuery.queryKey, [workspace]);
  queryClient.setQueryData(layoutQueryKey(workspace.id), null);
  queryClient.setQueryData(sessionsQuery.queryKey, [thread, ...sampleSessions]);
  seedCheckoutFiles(queryClient, { workspaceId: workspace.id });
});

const at = (search = "") => appAt(`/projects/loom/workspaces/${workspace.id}${search}`);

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
 * Nothing chosen: the workspace tree shows, with no docked areas, and the
 * switcher's buttons are a thumb's height. Selecting a Workspace shows its
 * Agent panel.
 */
export const NothingChosen = meta.story({
  ...appAt("/"),
  beforeEach: withWorkspace,
  play: async ({ canvas, canvasElement }) => {
    const tree = await canvas.findByRole("navigation", { name: "Workspaces" }, slow);
    await showing(canvasElement, "Workspaces");
    await expect(canvas.queryByRole("group", { name: "Areas" })).toBeNull();
    for (const button of switcher(canvasElement).getAllByRole("button")) {
      await expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    }
    await fits(canvasElement);

    await userEvent.click(within(tree).getByRole("link", { name: new RegExp(workspace.title) }));
    await showing(canvasElement, "Agent");
    await expect(
      await canvas.findByRole("heading", { name: workspace.title, level: 1 }, slow),
    ).toBeVisible();
    await fits(canvasElement);
  },
});

/** At a Workspace the Agent panel shows its thread first. */
export const TheAgentPanel = meta.story({
  ...at(),
  beforeEach: withWorkspace,
  play: async ({ canvas, canvasElement }) => {
    await expect(
      await canvas.findByRole("heading", { name: workspace.title, level: 1 }, slow),
    ).toBeVisible();
    await showing(canvasElement, "Agent");
    await expect(canvas.getByRole("textbox", { name: "Message" })).toBeVisible();
    await fits(canvasElement);
  },
});

/**
 * Files, from the switcher: tapping a file shows it as the tab, which the
 * switcher then offers by name. Back returns to Files.
 */
export const TheFiles = meta.story({
  ...at(),
  beforeEach: withWorkspace,
  play: async ({ canvas, canvasElement }) => {
    await showing(canvasElement, "Agent");
    await userEvent.click(switcher(canvasElement).getByRole("button", { name: "Files" }));
    await showing(canvasElement, "Files");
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
    queryClient.setQueryData(sessionsQuery.queryKey, [thread, ...sampleSessions]);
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
 * context" does what dropping the tab on the composer does: the Agent panel
 * shows, with the file as a chip.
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
    await showing(canvasElement, "Agent");
    const context = await canvas.findByRole("list", { name: "Context" }, slow);
    await expect(context).toHaveTextContent("app.ts");
    // The tab stays one tap away.
    await expect(switcher(canvasElement).getByRole("button", { name: "app.ts" })).toBeVisible();
    await fits(canvasElement);
  },
});

/** Closing the tab from its menu: the switcher no longer offers it, and the Agent panel shows. */
export const ClosingATab = meta.story({
  ...at("?tab=file:src/app.ts"),
  beforeEach: withWorkspace,
  play: async ({ canvas, canvasElement }) => {
    await showing(canvasElement, "app.ts");
    await userEvent.click(canvas.getByRole("button", { name: "Tab menu" }));
    await userEvent.click(
      await within(canvasElement.ownerDocument.body).findByRole("menuitem", { name: "Close tab" }),
    );
    await showing(canvasElement, "Agent");
    await expect(switcher(canvasElement).queryByRole("button", { name: "app.ts" })).toBeNull();
  },
});

/** The Chat waiting on an approval, from the sample Sessions every story starts with. */
const waiting = sampleSessions[0] as Session;

/**
 * The inbox, as the installed app opens it: the one panel showing, with
 * answers a thumb can press. Selecting a Session shows its thread in the
 * Agent panel.
 */
export const TheInbox = meta.story({
  ...appAt("/?panel=inbox"),
  play: async ({ canvas, canvasElement }) => {
    await expect(
      await canvas.findByRole("heading", { name: "Needs you", level: 1 }, slow),
    ).toBeVisible();
    // The switcher doesn't offer the inbox: the top bar does.
    await expect(switcher(canvasElement).queryByRole("button", { current: true })).toBeNull();
    const item = canvas.getByRole("article", { name: waiting.title });
    await expect(
      await within(item).findByRole("region", { name: `Approval for ${waiting.title}` }, slow),
    ).toBeVisible();
    await fits(canvasElement);

    await userEvent.click(within(item).getByRole("link"));
    await expect(
      await canvas.findByRole("heading", { name: waiting.title, level: 1 }, slow),
    ).toBeVisible();
    await showing(canvasElement, "Agent");
    await expect(canvas.queryByRole("heading", { name: "Needs you", level: 1 })).toBeNull();
    await fits(canvasElement);
  },
});

/** A notification's link names the thread alone: the phone shows it in the Agent panel. */
export const ANotificationLink = meta.story({
  ...appAt(`/projects/loom?thread=${waiting.id}`),
  play: async ({ canvas, canvasElement }) => {
    await expect(
      await canvas.findByRole("heading", { name: waiting.title, level: 1 }, slow),
    ).toBeVisible();
    await showing(canvasElement, "Agent");
    await expect(await canvas.findByRole("region", { name: "Approval" }, slow)).toBeVisible();
    await fits(canvasElement);
  },
});
