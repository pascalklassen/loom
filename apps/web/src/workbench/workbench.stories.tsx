import type { Session, WorkbenchLayout, Workspace } from "@loom/contract";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import preview from "../../.storybook/preview.tsx";
import { sampleSessions } from "../chats/chat-samples.ts";
import { monacoReady } from "../code/monaco.ts";
import { seedCheckoutFiles } from "../files/file-samples.ts";
import { mixedStatus, seedGit } from "../git/git-samples.ts";
import { seedWorkspaceStream, workspacesQuery } from "../workspaces/workspaces-query.ts";
import { layoutQueryKey } from "./layout-query.ts";

// Code at an address (`appAt`), in the frame, from the seeded cache.

const idle = sampleSessions[1] as Session;

const worktree: NonNullable<Workspace["worktree"]> = {
  path: "D:\\loom-worktrees\\loom\\make-the-checkout-faster",
  branch: "loom/make-the-checkout-faster",
  baseBranch: "main",
  branchKept: null,
  notes: [],
};

const checkout: Workspace = {
  id: "6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e6f",
  projectId: "loom",
  title: "Make the checkout faster",
  state: "open",
  worktree,
  sessionId: idle.id,
  setup: null,
  check: null,
  landing: null,
  source: null,
  lastError: null,
  createdAt: 1,
  updatedAt: 1,
};

const settingUp: Workspace = {
  ...checkout,
  id: "0a9b8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d",
  title: "Rename the Chat page",
  state: "setting-up",
  worktree: { ...worktree, branch: "loom/rename-the-chat-page" },
  sessionId: null,
  createdAt: 2,
};

const sampleWorkspaces = [settingUp, checkout];

/** Two Workspaces in loom-reimagined, each with no stored layout yet. */
const withWorkspaces = seeded((queryClient) => {
  queryClient.setQueryData(workspacesQuery.queryKey, sampleWorkspaces);
  for (const workspace of sampleWorkspaces) {
    queryClient.setQueryData(layoutQueryKey(workspace.id), null);
    seedCheckoutFiles(queryClient, { workspaceId: workspace.id });
  }
});

const meta = preview.meta({
  tags: ["ai-generated"],
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
  // The open Workspace's stream, so its page shows without a server.
  beforeEach: () =>
    seedWorkspaceStream({ workspace: checkout, output: { setup: "", check: "" }, sessions: [] }),
});

const slow = { timeout: 5000 };

/** A Project's code: Files beside an empty editor, and its base branch in the status bar. */
export const AProjectsCode = meta.story({
  ...appAt("/projects/loom/code"),
  beforeEach: withWorkspaces,
  play: async ({ canvas }) => {
    const crumbs = await canvas.findByRole("navigation", { name: "Breadcrumb" }, slow);
    await expect(crumbs).toHaveTextContent("loom-reimagined/Code");
    await expect(await canvas.findByTestId("branch")).toHaveTextContent("main");
    await expect(canvas.getByRole("button", { name: "Files" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const nav = within(canvas.getByRole("navigation", { name: "Sidebar" }));
    await expect(nav.getAllByRole("link", { current: "page" })[0]).toHaveTextContent("Code");
  },
});

/** A Workspace's code: the way back up goes over the Workspace, and the branch is its own. */
export const AWorkspacesCode = meta.story({
  ...appAt(`/projects/loom/workspaces/${checkout.id}/code?tab=file:src/app.ts`),
  loaders: [async () => void (await monacoReady())],
  beforeEach: withWorkspaces,
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("tab", { name: "app.ts", selected: true }, slow),
    ).toBeVisible();
    const crumbs = within(canvas.getByRole("navigation", { name: "Breadcrumb" }));
    await expect(crumbs.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "loom-reimagined",
      checkout.title,
    ]);
    await expect(canvas.getByTestId("branch")).toHaveTextContent("loom/make-the-checkout-faster");
    await userEvent.click(crumbs.getByRole("link", { name: checkout.title }));
    await expect(
      await canvas.findByRole("heading", { name: checkout.title, level: 1 }, slow),
    ).toBeVisible();
    // What the page put at the bar's end went with it.
    await expect(canvas.queryByRole("group", { name: "Areas" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await expect(
      await canvas.findByRole("tab", { name: "app.ts", selected: true }, slow),
    ).toBeVisible();
  },
});

/** The top bar's toggles, and Alt+E and Alt+G: Files, Changes and the bottom area come and go. */
export const HidingAnArea = meta.story({
  ...appAt(`/projects/loom/workspaces/${checkout.id}/code`),
  beforeEach: withWorkspaces,
  play: async ({ canvas }) => {
    const areas = within(await canvas.findByRole("group", { name: "Areas" }, slow));
    const pressed = (name: string) =>
      areas.getByRole("button", { name }).getAttribute("aria-pressed");
    await waitFor(() => expect(pressed("Files")).toBe("true"));
    await userEvent.click(areas.getByRole("button", { name: "Files" }));
    await expect(pressed("Files")).toBe("false");
    // Another panel takes the area's place, and the bar marks it.
    await userEvent.keyboard("{Alt>}g{/Alt}");
    await waitFor(() => expect(pressed("Changes")).toBe("true"));
    await expect(pressed("Files")).toBe("false");
    await userEvent.keyboard("{Alt>}e{/Alt}");
    await waitFor(() => expect(pressed("Files")).toBe("true"));
    await expect(pressed("Bottom area")).toBe("true");
    await userEvent.click(areas.getByRole("button", { name: "Bottom area" }));
    await expect(pressed("Bottom area")).toBe("false");
  },
});

/** Alt+A goes from the code to the Workspace's chat. */
export const ToTheChatFromTheKeyboard = meta.story({
  ...appAt(`/projects/loom/workspaces/${checkout.id}/code`),
  beforeEach: withWorkspaces,
  play: async ({ canvas }) => {
    await canvas.findByRole("group", { name: "Areas" }, slow);
    await userEvent.keyboard("{Alt>}a{/Alt}");
    await expect(
      await canvas.findByRole("heading", { name: checkout.title, level: 1 }, slow),
    ).toBeVisible();
  },
});

/**
 * The status bar at a Workspace with a file open: its branch, how many files
 * it changed, its latest Check, then the editor's cursor, indentation,
 * encoding and language.
 */
export const TheStatusBar = meta.story({
  ...appAt(`/projects/loom/workspaces/${checkout.id}/code?tab=file:src/app.ts`),
  loaders: [async () => void (await monacoReady())],
  beforeEach: seeded((queryClient) => {
    const checked: Workspace = {
      ...checkout,
      check: {
        id: "3c1f6a2e-9b8d-4e7c-a6f5-0d1e2c3b4a59",
        kind: "check",
        command: "pnpm check",
        state: "passed",
        exitCode: 0,
        output: "",
        startedAt: 1,
        endedAt: 2,
      },
    };
    queryClient.setQueryData(workspacesQuery.queryKey, [checked]);
    queryClient.setQueryData(layoutQueryKey(checkout.id), null);
    seedCheckoutFiles(queryClient, { workspaceId: checkout.id });
    seedGit(queryClient, checkout.id, mixedStatus);
  }),
  play: async ({ canvas }) => {
    const bar = await canvas.findByRole("contentinfo", { name: "Status" }, slow);
    await expect(within(bar).getByTestId("changes")).toHaveTextContent("5 changes");
    await expect(within(bar).getByTestId("check")).toHaveTextContent("Check passed");
    const editor = await within(bar).findByTestId("editor-status", {}, slow);
    await expect(editor).toHaveTextContent("Ln 1, Col 1");
    await expect(editor).toHaveTextContent("UTF-8");
    await expect(editor).toHaveTextContent("TypeScript");
    await expect(editor).toHaveTextContent(/Spaces: \d|Tab size: \d/);
  },
});

/**
 * A layout an older Loom kept: README.md and app.ts in tabs beside Settings,
 * the Agent panel at the right and the bottom area hidden.
 */
const storedLayout: WorkbenchLayout = {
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
            type: "branch",
            size: 540,
            data: [
              {
                type: "leaf",
                size: 480,
                data: {
                  id: "main",
                  views: ["settings", "file:src/app.ts", "file:.gitignore"],
                  activeView: "file:.gitignore",
                },
              },
              { type: "leaf", size: 220, visible: false, data: { id: "bottom", views: [] } },
            ],
          },
          {
            type: "leaf",
            size: 400,
            data: { id: "3", views: ["agent"], activeView: "agent" },
          },
        ],
      },
      width: 1200,
      height: 700,
      orientation: "HORIZONTAL",
    },
    panels: {
      workspaces: {
        id: "workspaces",
        contentComponent: "workspaces",
        title: "Workspaces",
        params: { kind: "workspaces" },
      },
      settings: {
        id: "settings",
        contentComponent: "settings",
        title: "Settings",
        params: { kind: "settings" },
      },
      "file:src/app.ts": {
        id: "file:src/app.ts",
        contentComponent: "file",
        title: "app.ts",
        params: { kind: "file", path: "src/app.ts", pinned: true },
      },
      "file:.gitignore": {
        id: "file:.gitignore",
        contentComponent: "file",
        title: ".gitignore",
        params: { kind: "file", path: ".gitignore", pinned: true },
      },
      agent: { id: "agent", contentComponent: "agent", title: "Agent", params: { kind: "agent" } },
    },
    activeGroup: "main",
  },
};

/**
 * A Workspace's layout comes back as it was left. One from before Code was a
 * page of its own keeps its files; what is a page now is dropped.
 */
export const WithAStoredLayout = meta.story({
  ...appAt(`/projects/loom/workspaces/${checkout.id}/code`),
  loaders: [async () => void (await monacoReady())],
  beforeEach: seeded((queryClient) => {
    queryClient.setQueryData(workspacesQuery.queryKey, sampleWorkspaces);
    queryClient.setQueryData(layoutQueryKey(checkout.id), storedLayout);
    seedCheckoutFiles(queryClient, { workspaceId: checkout.id });
  }),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("tab", { name: ".gitignore", selected: true }, slow),
    ).toBeVisible();
    await expect(canvas.getAllByRole("tab").map((tab) => tab.ariaLabel)).toEqual([
      "app.ts",
      ".gitignore",
    ]);
    await expect(canvas.getByRole("button", { name: "Bottom area" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  },
});
