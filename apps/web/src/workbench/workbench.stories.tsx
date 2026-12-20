import type { Session, WorkbenchLayout, Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import preview from "../../.storybook/preview.tsx";
import { sampleSessions, sampleThreads } from "../chats/chat-samples.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { monacoReady } from "../code/monaco.ts";
import { seedCheckoutFiles } from "../files/file-samples.ts";
import { mixedStatus, seedGit } from "../git/git-samples.ts";
import { host } from "../host.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { routeTree } from "../routeTree.gen.ts";
import { seedWorkspaceStream, workspacesQuery } from "../workspaces/workspaces-query.ts";
import { layoutQueryKey } from "./layout-query.ts";

// The workbench at an address (`appAt`), from the seeded cache. Loom's own
// router can't be nested, since the framework mocks @tanstack/react-router.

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

const mod = () => (detectPlatform() === "mac" ? "Meta" : "Control");
const slow = { timeout: 5000 };

/** No Projects yet: the tree offers to add one. */
export const Empty = meta.story({
  ...appAt("/"),
  beforeEach: seeded((queryClient) => queryClient.setQueryData(projectsQuery.queryKey, [])),
  play: async ({ canvas }) => {
    const tree = await canvas.findByRole("navigation", { name: "Workspaces" }, slow);
    await expect(within(tree).getByText(/No Projects yet/)).toBeVisible();
    // The tree's header offers it too.
    for (const add of within(tree).getAllByRole("button", { name: "Add a Project" })) {
      await expect(add).toBeVisible();
    }
    await expect(canvas.queryByRole("navigation", { name: "Breadcrumb" })).toBeNull();
  },
});

/** A Project's main checkout: the breadcrumb names it, the status bar its base branch. */
export const WithAProject = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: withWorkspaces,
  play: async ({ canvas }) => {
    const crumbs = await canvas.findByRole("navigation", { name: "Breadcrumb" }, slow);
    await expect(crumbs).toHaveTextContent("loom-reimagined");
    await expect(canvas.getByTestId("branch")).toHaveTextContent("main");
    await expect(await canvas.findByRole("heading", { name: "Threads" }, slow)).toBeVisible();
  },
});

/**
 * A Project's thread opens as a tab, like a file, and puts itself in the URL;
 * "+" after the last tab starts a new one; Back returns to the thread.
 */
export const OpeningAThread = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: withWorkspaces,
  play: async ({ canvas, canvasElement }) => {
    const threads = await canvas.findByRole("list", { name: "Threads" }, slow);
    await userEvent.click(within(threads).getByRole("link", { name: idle.title }));
    await expect(
      await canvas.findByRole("heading", { name: idle.title, level: 1 }, slow),
    ).toBeVisible();
    await expect(canvas.getByRole("tab", { name: idle.title })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(canvas.getByRole("log", { name: "Transcript" })).toBeVisible();
    // "+" right after the last tab: a menu whose New thread opens the tab that starts one.
    await userEvent.click(canvas.getByRole("button", { name: "New tab" }));
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await body.findByRole("menuitem", { name: "New thread" }));
    await expect(canvas.getByRole("tab", { name: "New thread" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(await canvas.findByRole("textbox", { name: "Message" }, slow)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await expect(
      await canvas.findByRole("heading", { name: idle.title, level: 1 }, slow),
    ).toBeVisible();
  },
});

/** An old Chat link, from a notification say, opens its thread in the workbench. */
export const AnOldChatLink = meta.story({
  ...appAt(`/projects/loom/chats/${idle.id}`),
  beforeEach: withWorkspaces,
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("heading", { name: idle.title, level: 1 }, slow),
    ).toBeVisible();
    await expect(canvas.getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent(
      "loom-reimagined",
    );
  },
});

/** Alt A shows the Threads panel in the left area, as the left rail's Threads does. */
export const ThreadsFromTheKeyboard = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: withWorkspaces,
  play: async ({ canvas }) => {
    await canvas.findByRole("navigation", { name: "Workspaces" }, slow);
    const rail = canvas.getByRole("navigation", { name: "Left rail" });
    await expect(within(rail).getByRole("button", { name: "Threads" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await userEvent.keyboard("{Alt>}a{/Alt}");
    await expect(within(rail).getByRole("button", { name: "Threads" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // The panel's own New thread: the Project's page behind it has none.
    await expect(await canvas.findByRole("button", { name: "New thread" }, slow)).toBeVisible();
  },
});

/** A thread link that names no thread of the Project: its tab says so. */
export const AnUnknownThread = meta.story({
  ...appAt("/projects/loom?thread=00000000-0000-4000-8000-000000000000"),
  beforeEach: withWorkspaces,
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText(
        "That thread isn't in this Project. It may have been removed.",
        {},
        slow,
      ),
    ).toBeVisible();
    await expect(canvas.getByRole("tab", { name: "Thread" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  },
});

/** A Project without threads: the Threads panel says how to start one. */
export const NoThreadsYet = meta.story({
  ...appAt("/projects/docs?panel=threads"),
  beforeEach: withWorkspaces,
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("No threads yet. Start one with New thread.", {}, slow),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "New thread" })).toBeVisible();
  },
});

/** A Workspace: Project › Workspace in the breadcrumb, its branch below, its current thread and its page as tabs. */
export const WithAWorkspace = meta.story({
  ...appAt(`/projects/loom/workspaces/${checkout.id}`),
  beforeEach: (context) => {
    withWorkspaces(context);
    // Its current Session is one of its own.
    const queryClient = context.loaded.queryClient as QueryClient;
    queryClient.setQueryData(
      sessionsQuery.queryKey,
      sampleSessions.map((session) =>
        session.id === idle.id ? { ...session, workspaceId: checkout.id } : session,
      ),
    );
  },
  play: async ({ canvas }) => {
    const crumbs = await canvas.findByRole("navigation", { name: "Breadcrumb" }, slow);
    await expect(crumbs).toHaveTextContent("loom-reimagined");
    await expect(crumbs).toHaveTextContent("Make the checkout faster");
    // Only the last step is the current page; the Project's step is a way back.
    await waitFor(() =>
      expect(
        [...crumbs.querySelectorAll("[aria-current]")].map((crumb) => crumb.textContent),
      ).toEqual(["Make the checkout faster"]),
    );
    await expect(canvas.getByTestId("branch")).toHaveTextContent("loom/make-the-checkout-faster");
    // Its agent is at work: its current thread shows, in front of the Workspace's own page.
    await expect(await canvas.findByRole("tab", { name: idle.title }, slow)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(
      await canvas.findByRole("heading", { name: idle.title, level: 1 }, slow),
    ).toBeVisible();
    // The thread's header says the Workspace's state; its page is the tab behind.
    await expect(canvas.getByTestId("workspace-state")).toHaveTextContent("Idle");
    await expect(canvas.getByRole("tab", { name: "Overview" })).toHaveAttribute(
      "aria-selected",
      "false",
    );
  },
});

/** A Workspace setting up: its page shows how its Worktree and setup are doing. */
export const AWorkspaceSettingUp = meta.story({
  ...appAt(`/projects/loom/workspaces/${settingUp.id}`),
  beforeEach: (context) => {
    withWorkspaces(context);
    return seedWorkspaceStream({
      workspace: settingUp,
      output: { setup: "Installing dependencies…", check: "" },
      sessions: [],
    });
  },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("heading", { name: settingUp.title, level: 1 }, slow),
    ).toBeVisible();
    await expect(canvas.getByRole("tab", { name: "Overview" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(canvas.getByTestId("workspace-state")).toHaveTextContent("Running setup");
  },
});

/** "+" right after the last tab, open: the tabs it can start, for now a thread. */
export const TheNewTabMenu = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: withWorkspaces,
  play: async ({ canvas, canvasElement }) => {
    await canvas.findByRole("tab", { name: "Overview" }, slow);
    await userEvent.click(canvas.getByRole("button", { name: "New tab" }));
    const menu = await within(canvasElement.ownerDocument.body).findByRole("menu", {}, slow);
    await expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["New thread"]);
  },
});

/** A Project's New thread tab: the composer that starts a Chat. */
export const ANewChat = meta.story({
  ...appAt("/projects/loom?tab=thread:new"),
  beforeEach: withWorkspaces,
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("heading", { name: "New thread", level: 1 }, slow),
    ).toBeVisible();
    await expect(canvas.getByText("A Chat in the Project's own folder.")).toBeVisible();
    await expect(canvas.getByRole("form", { name: "Start a Chat" })).toBeVisible();
  },
});

/**
 * The status bar at a Workspace with a file open: its branch, how many files
 * it changed, its latest Check, then the editor's cursor, indentation,
 * encoding and language.
 */
export const TheStatusBar = meta.story({
  ...appAt(`/projects/loom/workspaces/${checkout.id}?tab=file:src/app.ts`),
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
 * A Workspace's threads, from the left rail's Threads: each opens in a tab of
 * its own, and the tabs switch between them as between files.
 */
export const SwitchingThreads = meta.story({
  ...appAt(`/projects/loom/workspaces/${checkout.id}`),
  beforeEach: ({ loaded }) => {
    const queryClient = loaded.queryClient as QueryClient;
    withWorkspaces({ loaded });
    const threaded: Workspace = { ...checkout, sessionId: sampleThreads[0]!.id };
    queryClient.setQueryData(workspacesQuery.queryKey, [settingUp, threaded]);
    queryClient.setQueryData(sessionsQuery.queryKey, [...sampleThreads, ...sampleSessions]);
    return seedWorkspaceStream({
      workspace: threaded,
      output: { setup: "", check: "" },
      sessions: sampleThreads,
    });
  },
  play: async ({ canvas }) => {
    const [current, older] = sampleThreads as [Session, Session];
    await canvas.findByRole("navigation", { name: "Workspaces" }, slow);
    await userEvent.click(
      within(canvas.getByRole("navigation", { name: "Left rail" })).getByRole("button", {
        name: "Threads",
      }),
    );
    const list = await canvas.findByRole("list", { name: "Threads" }, slow);
    await userEvent.click(within(list).getByRole("link", { name: current.title }));
    await expect(
      await canvas.findByRole("heading", { name: current.title, level: 1 }, slow),
    ).toBeVisible();
    await userEvent.click(
      within(canvas.getByRole("list", { name: "Threads" })).getByRole("link", {
        name: older.title,
      }),
    );
    await expect(
      await canvas.findByRole("heading", { name: older.title, level: 1 }, slow),
    ).toBeVisible();
    // Both stay open, a tab each.
    await userEvent.click(canvas.getByRole("tab", { name: current.title }));
    await expect(
      await canvas.findByRole("heading", { name: current.title, level: 1 }, slow),
    ).toBeVisible();
  },
});

/** Selecting in the tree is a navigation: the breadcrumb follows, and Back returns. */
export const SelectingInTheTree = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: withWorkspaces,
  play: async ({ canvas }) => {
    const tree = await canvas.findByRole("navigation", { name: "Workspaces" }, slow);
    const crumbs = canvas.getByRole("navigation", { name: "Breadcrumb" });
    await userEvent.click(within(tree).getByRole("link", { name: /Make the checkout faster/ }));
    await waitFor(() => expect(crumbs).toHaveTextContent("Make the checkout faster"));
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(crumbs).not.toHaveTextContent("Make the checkout faster"));
    await expect(crumbs).toHaveTextContent("loom-reimagined");
  },
});

/** A new Workspace starts from the tree, with its first message. */
export const StartingAWorkspace = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: withWorkspaces,
  play: async ({ canvas, canvasElement }) => {
    const tree = await canvas.findByRole("navigation", { name: "Workspaces" }, slow);
    await userEvent.click(
      within(tree).getByRole("button", { name: "New Workspace in loom-reimagined" }),
    );
    const dialog = await within(canvasElement.ownerDocument.body).findByRole("dialog", {
      name: "New Workspace",
    });
    await expect(
      within(dialog).getByRole("button", { name: "Project: loom-reimagined" }),
    ).toBeVisible();
    await expect(within(dialog).getByRole("textbox", { name: "Create from" })).toHaveFocus();
    await expect(within(dialog).getByRole("textbox", { name: "First message" })).toBeVisible();
  },
});

/** Settings is a single tab: opening it again focuses the one there is. */
export const SettingsTab = meta.story({
  ...appAt("/projects/loom?tab=settings"),
  beforeEach: withWorkspaces,
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("heading", { name: "Settings", level: 1 }, slow),
    ).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Doctor" }));
    await expect(await canvas.findByRole("heading", { name: "Doctor", level: 1 })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Settings" }));
    await expect(
      await canvas.findByRole("tab", { name: "Settings", selected: true }),
    ).toBeVisible();
    await expect(canvas.getAllByRole("tab", { name: "Settings" })).toHaveLength(1);
    await expect(canvas.getAllByRole("tab", { name: "Doctor" })).toHaveLength(1);
  },
});

/** Mod+Comma opens Settings where the person is; Mod+K opens the palette. */
export const FromTheKeyboard = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: withWorkspaces,
  play: async ({ canvas, canvasElement }) => {
    await canvas.findByRole("navigation", { name: "Workspaces" }, slow);
    await userEvent.keyboard(`{${mod()}>}[Comma]{/${mod()}}`);
    await expect(
      await canvas.findByRole("heading", { name: "Settings", level: 1 }, slow),
    ).toBeVisible();
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.keyboard(`{${mod()}>}k{/${mod()}}`);
    await expect(await body.findByRole("dialog")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect(body.queryByRole("dialog")).toBeNull();
  },
});

/** The left rail hides the left area by its shown panel, and shows it again; the bar hides the bottom one. */
export const HidingAnArea = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: withWorkspaces,
  play: async ({ canvas }) => {
    await canvas.findByRole("navigation", { name: "Workspaces" }, slow);
    const rail = canvas.getByRole("navigation", { name: "Left rail" });
    const tree = within(rail).getByRole("button", { name: "Workspaces" });
    await expect(tree).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(tree);
    await expect(tree).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(tree);
    await expect(tree).toHaveAttribute("aria-pressed", "true");
    await expect(await canvas.findByRole("navigation", { name: "Workspaces" }, slow)).toBeVisible();
    // Another panel takes the area's place, and the rail marks it.
    await userEvent.click(within(rail).getByRole("button", { name: "Files" }));
    await expect(within(rail).getByRole("button", { name: "Files" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(tree).toHaveAttribute("aria-pressed", "false");
    const bottom = canvas.getByRole("button", { name: "Bottom area" });
    await expect(bottom).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(bottom);
    await expect(bottom).toHaveAttribute("aria-pressed", "false");
  },
});

/** The page as the desktop window on Windows hosts it; returns the browser's host back. */
function asTheDesktopWindow(): () => void {
  const browser = host.titleBar;
  host.titleBar = {
    showAppMenu: fn(async () => {}).mockName("showAppMenu"),
    setLook: fn(async () => {}).mockName("setLook"),
  };
  return () => {
    host.titleBar = browser;
  };
}

/**
 * The desktop window on Windows, where the top bar is the title bar: "…"
 * opens the application menu under itself, and the window's buttons take the
 * bar's colours and height.
 */
export const InTheDesktopWindow = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: (context) => {
    withWorkspaces(context);
    return asTheDesktopWindow();
  },
  play: async ({ canvas }) => {
    const titleBar = host.titleBar!;
    await canvas.findByRole("navigation", { name: "Workspaces" }, slow);
    await waitFor(() =>
      expect(titleBar.setLook).toHaveBeenCalledWith({
        color: expect.stringMatching(/^#[0-9a-f]{6}$/),
        symbolColor: expect.stringMatching(/^#[0-9a-f]{6}$/),
        height: 47,
      }),
    );
    const menu = canvas.getByRole("button", { name: "Application menu" });
    await userEvent.click(menu);
    const { left, bottom } = menu.getBoundingClientRect();
    await expect(titleBar.showAppMenu).toHaveBeenCalledWith({ x: left, y: bottom });
    // The native menu takes the focus; the shot shows the button at rest.
    menu.blur();
  },
});

/** The browser, whose window has its own menu: no "…". */
export const InABrowser = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: withWorkspaces,
  play: async ({ canvas }) => {
    await canvas.findByRole("navigation", { name: "Workspaces" }, slow);
    await expect(canvas.queryByRole("button", { name: "Application menu" })).toBeNull();
  },
});

/** A layout the server kept: Settings and Doctor side by side in tabs, the bottom area hidden. */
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
                data: { id: "main", views: ["settings", "doctor"], activeView: "doctor" },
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
      doctor: {
        id: "doctor",
        contentComponent: "doctor",
        title: "Doctor",
        params: { kind: "doctor" },
      },
      agent: { id: "agent", contentComponent: "agent", title: "Agent", params: { kind: "agent" } },
    },
    activeGroup: "main",
  },
};

/** A Workspace whose layout the server kept comes back as it was left. */
export const WithAStoredLayout = meta.story({
  ...appAt(`/projects/loom/workspaces/${checkout.id}`),
  beforeEach: seeded((queryClient) => {
    queryClient.setQueryData(workspacesQuery.queryKey, sampleWorkspaces);
    queryClient.setQueryData(layoutQueryKey(checkout.id), storedLayout);
  }),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("heading", { name: "Doctor", level: 1 }, slow),
    ).toBeVisible();
    await expect(canvas.getByRole("tab", { name: "Settings" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Bottom area" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  },
});

/** The Chat waiting on an approval, from the sample Sessions every story starts with. */
const waiting = sampleSessions[0] as Session;

/**
 * The right rail's Needs you opens the inbox in the right area, and its count
 * is live. Selecting a Session opens its thread as a tab beside the inbox;
 * closing the inbox and pressing Needs you again brings it back.
 */
export const NeedsYouInbox = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: withWorkspaces,
  play: async ({ canvas, loaded }) => {
    await canvas.findByRole("list", { name: "Threads" }, slow);
    await userEvent.click(canvas.getByRole("button", { name: "Needs you (1 waiting)" }));
    const list = await canvas.findByRole("list", { name: "Waiting for you" }, slow);
    await expect(canvas.getByRole("tab", { name: "Needs you" })).toBeVisible();
    // The Project's page still shows beside it.
    await expect(canvas.getByRole("list", { name: "Threads" })).toBeVisible();

    // Another Session starts waiting: the badge and the list follow, and it is announced.
    const queryClient = loaded.queryClient as QueryClient;
    const asking = sampleSessions[1] as Session;
    queryClient.setQueryData(
      sessionsQuery.queryKey,
      sampleSessions.map((session) =>
        session.id === asking.id ? { ...session, state: "needs-you" as const } : session,
      ),
    );
    await expect(
      await canvas.findByRole("button", { name: "Needs you (2 waiting)" }, slow),
    ).toBeVisible();
    await expect(canvas.getByText("2 waiting for you")).toHaveAttribute("role", "status");
    await waitFor(() => expect(within(list).getAllByRole("article")).toHaveLength(2));

    // Selecting one opens its thread as a tab, beside the inbox.
    const item = within(list).getByRole("article", { name: waiting.title });
    await userEvent.click(within(item).getByRole("link"));
    await expect(
      await canvas.findByRole("heading", { name: waiting.title, level: 1 }, slow),
    ).toBeVisible();
    await waitFor(() => expect(within(item).getByRole("link")).toHaveAttribute("aria-current"));

    // Closed, it comes back from the right rail.
    await userEvent.click(
      within(canvas.getByRole("tab", { name: "Needs you" })).getByTitle("Close"),
    );
    await waitFor(() => expect(canvas.queryByRole("tab", { name: "Needs you" })).toBeNull());
    await userEvent.click(canvas.getByRole("button", { name: "Needs you (2 waiting)" }));
    await expect(await canvas.findByRole("list", { name: "Waiting for you" }, slow)).toBeVisible();
  },
});

/** The old Needs-you page's address, where the installed app starts, opens the inbox. */
export const TheOldNeedsYouLink = meta.story({
  ...appAt("/needs-you"),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("heading", { name: "Needs you", level: 1 }, slow),
    ).toBeVisible();
    await expect(canvas.getByRole("article", { name: waiting.title })).toBeVisible();
  },
});

/** A Project's menu opens Settings, which lists the Projects to reorder or remove. */
export const ManagingProjects = meta.story({
  ...appAt("/"),
  play: async ({ canvas }) => {
    const tree = await canvas.findByRole("navigation", { name: "Workspaces" }, slow);
    await userEvent.click(within(tree).getByRole("button", { name: "loom-reimagined actions" }));
    const body = within(document.body);
    await userEvent.click(await body.findByRole("menuitem", { name: "Project settings" }));
    await expect(
      await canvas.findByRole("heading", { name: "Settings", level: 1 }, slow),
    ).toBeVisible();
    const projects = canvas.getByRole("list", { name: "Projects" });
    await expect(within(projects).getAllByRole("listitem")).toHaveLength(2);
    await expect(
      within(projects).getByRole("button", { name: "Move loom-reimagined up" }),
    ).toBeDisabled();
    await expect(
      within(projects).getByRole("button", { name: "Move loom-docs down" }),
    ).toBeDisabled();
    await expect(within(projects).getByRole("button", { name: "Remove loom-docs" })).toBeEnabled();
  },
});

/**
 * The first run: the empty tree points at the Doctor tab, which starts with
 * "Before you start" and ends with the live updates from the server.
 */
export const TheFirstRun = meta.story({
  ...appAt("/"),
  beforeEach: seeded((queryClient) => queryClient.setQueryData(projectsQuery.queryKey, [])),
  play: async ({ canvas }) => {
    const tree = await canvas.findByRole("navigation", { name: "Workspaces" }, slow);
    await userEvent.click(
      within(tree).getByRole("button", { name: "Before you start: check this machine" }),
    );
    await expect(
      await canvas.findByRole("heading", { name: "Doctor", level: 1 }, slow),
    ).toBeVisible();
    const firstRun = canvas.getByRole("region", { name: "Before you start" });
    await expect(within(firstRun).getByRole("button", { name: "Done" })).toBeVisible();
    await expect(canvas.getByRole("list", { name: "Checks" })).toBeVisible();
    const live = canvas.getByRole("region", { name: "Live updates" });
    await expect(within(live).getByTestId("tick-count")).toHaveTextContent("42");
    await expect(within(live).getByTestId("live-status")).toHaveTextContent("live");
  },
});

/** The old Projects page's address, once Loom's home, opens Settings, where the Projects are. */
export const TheOldProjectsPage = meta.story({
  ...appAt("/projects"),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("heading", { name: "Settings", level: 1 }, slow),
    ).toBeVisible();
    await expect(canvas.getByRole("list", { name: "Projects" })).toBeVisible();
  },
});

/** An address that names no place says so, and leads back to the workbench. */
export const NotFound = meta.story({
  // Bound to the root: no route matches, so `appAt` can't name one.
  parameters: { tanstack: { router: { route: routeTree, path: "/nowhere" as "/" } } },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("heading", { name: "Nothing here", level: 1 }, slow),
    ).toBeVisible();
    await expect(canvas.getByRole("link", { name: "Go to the workbench" })).toBeVisible();
  },
});

/** An unknown address in the desktop window: a bar of its own still moves the window and opens its menu. */
export const NotFoundInTheDesktopWindow = meta.story({
  parameters: { tanstack: { router: { route: routeTree, path: "/nowhere" as "/" } } },
  beforeEach: asTheDesktopWindow,
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("heading", { name: "Nothing here", level: 1 }, slow),
    ).toBeVisible();
    const menu = canvas.getByRole("button", { name: "Application menu" });
    await userEvent.click(menu);
    await expect(host.titleBar!.showAppMenu).toHaveBeenCalled();
    menu.blur();
  },
});
