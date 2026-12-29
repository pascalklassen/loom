import type { Session, WorkbenchLayout, Workspace } from "@loom/contract";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import preview from "../../.storybook/preview.tsx";
import { sampleSessions } from "../chats/chat-samples.ts";
import { monacoReady, peekMonaco } from "../code/monaco.ts";
import { foundLoom, longFile, seedCheckoutFiles, seedFound } from "../files/file-samples.ts";
import { mixedStatus, seedGit } from "../git/git-samples.ts";
import { seedWorkspaceStream, workspacesQuery } from "../workspaces/workspaces-query.ts";
import { layoutQueryKey } from "./layout-query.ts";
import { useRightSidebar } from "./right-sidebar-store.ts";

// Code at an address (`appAt`), in the frame, from the seeded cache: what opens
// the first time, the right sidebar, the status line, and layouts from before.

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
    queryClient.setQueryData(layoutQueryKey({ workspaceId: workspace.id }), null);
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

const rightSidebar = (canvas: ReturnType<typeof within>) =>
  canvas.findByRole("region", { name: "Right sidebar" }, slow);

/**
 * A Project's own code, the first time: its README, read-only, beside its
 * files. It has no changes, so the right sidebar has Files alone.
 */
export const AProjectsCode = meta.story({
  ...appAt("/projects/loom/code"),
  loaders: [async () => void (await monacoReady())],
  beforeEach: withWorkspaces,
  play: async ({ canvas }) => {
    const crumbs = await canvas.findByRole("navigation", { name: "Breadcrumb" }, slow);
    await expect(crumbs).toHaveTextContent("loom-reimagined/Code");
    await expect(await canvas.findByTestId("branch")).toHaveTextContent("main");
    await expect(
      await canvas.findByRole("tab", { name: "README.md", selected: true }, slow),
    ).toBeVisible();
    const top = within(canvas.getByRole("banner"));
    await expect(top.getByText("Read only")).toBeVisible();
    await expect(top.queryByRole("button", { name: "Save" })).toBeNull();
    const side = within(await rightSidebar(canvas));
    await expect(side.getByRole("button", { name: "Files" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(side.queryByRole("button", { name: /^Changes/ })).toBeNull();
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
    await expect(canvas.queryByText("Read only")).toBeNull();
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
    await expect(canvas.queryByRole("button", { name: /right sidebar/ })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await expect(
      await canvas.findByRole("tab", { name: "app.ts", selected: true }, slow),
    ).toBeVisible();
  },
});

/** Nothing open: the page says where files are. */
export const NothingOpen = meta.story({
  ...appAt(`/projects/loom/workspaces/${checkout.id}/code?tab=file:README.md`),
  beforeEach: withWorkspaces,
  play: async ({ canvas }) => {
    const tab = await canvas.findByRole("tab", { name: "README.md", selected: true }, slow);
    // A middle click closes a tab, as its close mark does.
    await userEvent.pointer({ keys: "[MouseMiddle]", target: within(tab).getByText("README.md") });
    await expect(await canvas.findByText(/^No file is open/)).toBeVisible();
    await expect(canvas.queryByRole("tab")).toBeNull();
  },
});

/** The right sidebar hidden, from the top bar: the code has the room. */
export const TheRightSidebarHidden = meta.story({
  ...appAt(`/projects/loom/workspaces/${checkout.id}/code?tab=file:src/app.ts`),
  loaders: [async () => void (await monacoReady())],
  beforeEach: withWorkspaces,
  play: async ({ canvas }) => {
    await rightSidebar(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "Hide the right sidebar" }));
    await waitFor(() => expect(canvas.queryByRole("region", { name: "Right sidebar" })).toBeNull());
    await expect(canvas.getByRole("button", { name: "Show the right sidebar" })).toBeVisible();
  },
});

/** Alt+G and Alt+E show Changes and Files, bring the sidebar back, and take the keyboard there. */
export const TheRightSidebarFromTheKeyboard = meta.story({
  ...appAt(`/projects/loom/workspaces/${checkout.id}/code?tab=file:src/app.ts`),
  beforeEach: withWorkspaces,
  play: async ({ canvas }) => {
    await rightSidebar(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "Hide the right sidebar" }));
    await userEvent.keyboard("{Alt>}g{/Alt}");
    const side = await rightSidebar(canvas);
    const changes = within(side).getByRole("button", { name: "Changes" });
    await expect(changes).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(side.contains(document.activeElement)).toBe(true));
    await userEvent.keyboard("{Alt>}e{/Alt}");
    await waitFor(() =>
      expect(within(side).getByRole("button", { name: "Files" })).toHaveAttribute(
        "aria-pressed",
        "true",
      ),
    );
    await expect(changes).toHaveAttribute("aria-pressed", "false");
  },
});

const withFound = seeded((queryClient) => {
  withWorkspaces({ loaded: { queryClient } });
  seedFound(queryClient, { workspaceId: checkout.id }, "loom", foundLoom);
});

/** Presses Search in Code's shortcut, and waits until the caret is in its field. */
async function searchInCode(canvas: ReturnType<typeof within>) {
  await userEvent.keyboard("{Control>}{Shift>}f{/Shift}{/Control}");
  const field = await canvas.findByRole("textbox", { name: "Search in Code" }, slow);
  await waitFor(() => expect(field).toHaveFocus(), slow);
  return field;
}

/** Waits until the editor of `path` has the line in its middle, marked. */
async function shownLine(path: string, line: number) {
  await waitFor(() => {
    const editor = peekMonaco()
      ?.editor.getEditors()
      .find((each) => each.getModel()?.uri.path.endsWith(path));
    expect(editor?.getPosition()?.lineNumber).toBe(line);
    const lastLine = editor?.getModel()?.getLineCount() ?? 0;
    const [seen] = editor?.getVisibleRanges() ?? [];
    // With as many lines before it as fit, up to half a window.
    expect(seen?.startLineNumber).toBeLessThanOrEqual(Math.max(1, line - 10));
    expect(seen?.endLineNumber).toBeGreaterThanOrEqual(Math.min(line + 10, lastLine));
    expect(editor?.getDomNode()?.querySelector(".view-overlays .bg-chosen")).not.toBeNull();
  }, slow);
}

/**
 * Ctrl+Shift+F shows Search with the caret in its field, over a hidden sidebar
 * too. A result opens its file at the line, marked; in a tab that is open
 * already as well, and a Markdown file as its source.
 */
export const SearchInCode = meta.story({
  ...appAt(`/projects/loom/workspaces/${checkout.id}/code?tab=markdown:README.md`),
  loaders: [async () => void (await monacoReady())],
  beforeEach: withFound,
  play: async ({ canvas }) => {
    await rightSidebar(canvas);
    await canvas.findByRole("tab", { name: "README.md", selected: true }, slow);
    await userEvent.click(canvas.getByRole("button", { name: "Hide the right sidebar" }));
    await userEvent.type(await searchInCode(canvas), "loom");
    const heading = await canvas.findByRole("button", { name: /^Line 1 # loom/ }, slow);
    await userEvent.click(heading);
    await shownLine("README.md", 1);
    await userEvent.dblClick(canvas.getByRole("button", { name: /^Line 2/ }));
    await shownLine("package.json", 2);
    await userEvent.click(canvas.getByRole("button", { name: /^Line 150/ }));
    await canvas.findByRole("tab", { name: "steps.ts", selected: true }, slow);
    await shownLine(longFile, 150);
    // Away and back: the tab that is open goes to the line again. A pressed tab comes to
    // the front in the next frame, and on a busy machine that is after the next press.
    await userEvent.click(canvas.getByRole("tab", { name: "package.json" }));
    await canvas.findByRole("tab", { name: "package.json", selected: true }, slow);
    await userEvent.click(canvas.getByRole("button", { name: /^Line 150/ }));
    await canvas.findByRole("tab", { name: "steps.ts", selected: true }, slow);
    await shownLine(longFile, 150);
    // Once more, and what was typed is there to be typed over.
    const field = (await searchInCode(canvas)) as HTMLInputElement;
    await expect(field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0)).toBe(
      "loom",
    );
  },
});

/** From a Workspace's page, the shortcut leads to its code, with the caret in the field. */
export const SearchInCodeFromAWorkspace = meta.story({
  ...appAt(`/projects/loom/workspaces/${checkout.id}`),
  beforeEach: withFound,
  play: async ({ canvas }) => {
    await canvas.findByRole("heading", { name: checkout.title, level: 1 }, slow);
    await searchInCode(canvas);
    await expect(
      within(await rightSidebar(canvas)).getByRole("button", { name: "Search" }),
    ).toHaveAttribute("aria-pressed", "true");
  },
});

/** The sidebar's edge: the arrow keys move it, within 208 and 480 px; a double-click gives 272 back. */
export const SizingTheRightSidebar = meta.story({
  ...appAt(`/projects/loom/workspaces/${checkout.id}/code?tab=file:src/app.ts`),
  beforeEach: withWorkspaces,
  play: async ({ canvas }) => {
    const side = await rightSidebar(canvas);
    const wide = () => Math.round(side.getBoundingClientRect().width);
    await expect(wide()).toBe(272);
    const edge = canvas.getByRole("separator", { name: "Width of the right sidebar" });
    edge.focus();
    await userEvent.keyboard("{ArrowLeft}");
    await expect(wide()).toBe(288);
    await userEvent.keyboard("{Home}{ArrowLeft}");
    await expect(wide()).toBe(480);
    await userEvent.keyboard("{End}{ArrowRight}");
    await expect(wide()).toBe(208);
    await expect(edge).toHaveAttribute("aria-valuenow", "208");
    await userEvent.dblClick(edge);
    await expect(wide()).toBe(272);
  },
});

/**
 * Between a phone and a desk, both sidebars open: the way down to the code is
 * still readable in the top bar, which spans the right sidebar, and the status
 * line keeps the branch, the changes and the cursor's place apart.
 */
export const BothSidebarsOnATablet = meta.story({
  ...appAt(`/projects/loom/workspaces/${checkout.id}/code?tab=file:src/app.ts`),
  globals: { viewport: { value: "tablet" } },
  loaders: [async () => void (await monacoReady())],
  beforeEach: withWorkspaces,
  play: async ({ canvas }) => {
    await rightSidebar(canvas);
    await expect(
      await canvas.findByRole("tab", { name: "app.ts", selected: true }, slow),
    ).toBeVisible();
    const crumbs = canvas.getByRole("navigation", { name: "Breadcrumb" });
    for (const step of within(crumbs).getAllByRole("link")) {
      await expect(step.scrollWidth).toBeLessThanOrEqual(step.parentElement!.clientWidth);
    }
    const line = within(canvas.getByRole("contentinfo", { name: "Status" }));
    const editor = await line.findByTestId("editor-status", {}, slow);
    await expect(editor).toHaveTextContent("Ln 1, Col 1");
    await expect(line.getByTestId("branch").getBoundingClientRect().width).toBeGreaterThan(40);
    const changes = await line.findByTestId("changes", {}, slow);
    await expect(changes.getBoundingClientRect().right).toBeLessThan(
      editor.getBoundingClientRect().left,
    );
  },
});

/** The Workspace with changes, staged and not. */
const withChanges = seeded((queryClient) => {
  queryClient.setQueryData(workspacesQuery.queryKey, [checkout]);
  queryClient.setQueryData(layoutQueryKey({ workspaceId: checkout.id }), null);
  seedCheckoutFiles(queryClient, { workspaceId: checkout.id });
  seedGit(queryClient, checkout.id, mixedStatus);
});

/** A file's change beside Changes, which marks its row. */
export const ADiff = meta.story({
  ...appAt(`/projects/loom/workspaces/${checkout.id}/code?tab=diff:README.md&panel=changes`),
  loaders: [async () => void (await monacoReady())],
  beforeEach: withChanges,
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("tab", { name: "README.md · Diff", selected: true }, slow),
    ).toBeVisible();
    const side = within(await rightSidebar(canvas));
    await expect(
      await side.findByRole("button", { name: /^README\.md modified/, current: true }, slow),
    ).toBeVisible();
    await canvas.findAllByRole("button", { name: /^Stage hunk/ }, slow);
  },
});

/** Alt+A goes from the code to the Workspace's chat. */
export const ToTheChatFromTheKeyboard = meta.story({
  ...appAt(`/projects/loom/workspaces/${checkout.id}/code`),
  beforeEach: withWorkspaces,
  play: async ({ canvas }) => {
    await rightSidebar(canvas);
    await userEvent.keyboard("{Alt>}a{/Alt}");
    await expect(
      await canvas.findByRole("heading", { name: checkout.title, level: 1 }, slow),
    ).toBeVisible();
  },
});

/**
 * The status line at a Workspace with a file open: its branch and how many
 * files it changed, which lead to Changes, then the editor's cursor,
 * indentation and language.
 */
export const TheStatusLine = meta.story({
  ...appAt(`/projects/loom/workspaces/${checkout.id}/code?tab=file:src/app.ts`),
  loaders: [async () => void (await monacoReady())],
  beforeEach: withChanges,
  play: async ({ canvas }) => {
    const line = within(await canvas.findByRole("contentinfo", { name: "Status" }, slow));
    await waitFor(() => expect(line.getByTestId("changes")).toHaveTextContent("5 changes"));
    const editor = await line.findByTestId("editor-status", {}, slow);
    await expect(editor).toHaveTextContent("Ln 1, Col 1");
    await expect(editor).toHaveTextContent("TypeScript");
    await expect(editor).toHaveTextContent(/Spaces: \d|Tab size: \d/);

    useRightSidebar.setState({ hidden: true });
    await userEvent.click(line.getByRole("button", { name: /5 changes$/ }));
    await expect(
      within(await rightSidebar(canvas)).getByRole("button", { name: /^Changes/ }),
    ).toHaveAttribute("aria-pressed", "true");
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
    queryClient.setQueryData(layoutQueryKey({ workspaceId: checkout.id }), storedLayout);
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
    // One group is left, which nothing need be told apart from.
    await expect(canvas.queryByRole("button", { name: "Focus group" })).toBeNull();
  },
});
