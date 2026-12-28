import type { Project, Session, Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fireEvent, userEvent, waitFor, within } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { sampleProjects } from "../../.storybook/story-data.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { useTreeStore } from "./tree-store.ts";
import { WorkspaceTree } from "./workspace-tree.tsx";

// The tree in the left area, from a seeded cache: loom-reimagined with a
// Workspace in each state and three closed ones, loom-docs with one, and
// dotfiles with none.

const minute = 60_000;
const now = Date.now();

const dotfiles: Project = { ...sampleProjects[0]!, id: "dotfiles", name: "dotfiles", addedAt: 2 };

const ids = {
  needsYou: "1a000000-0000-4000-8000-000000000001",
  working: "1a000000-0000-4000-8000-000000000002",
  idle: "1a000000-0000-4000-8000-000000000003",
  threads: "1a000000-0000-4000-8000-000000000004",
  settingUp: "1a000000-0000-4000-8000-000000000005",
  setupFailed: "1a000000-0000-4000-8000-000000000006",
  landed: "1a000000-0000-4000-8000-000000000007",
  closed: "1a000000-0000-4000-8000-000000000008",
  failed: "1a000000-0000-4000-8000-000000000009",
  docs: "1a000000-0000-4000-8000-00000000000a",
};

function workspace(
  id: string,
  title: string,
  createdAt: number,
  more: Partial<Workspace> = {},
): Workspace {
  const slug = title.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-");
  return {
    id,
    projectId: "loom",
    title,
    state: "open",
    worktree: {
      path: `D:\\loom-worktrees\\loom\\${slug}`,
      branch: `loom/${slug}`,
      baseBranch: "main",
      branchKept: null,
      notes: [],
    },
    sessionId: id.replace("1a", "5e"),
    setup: null,
    check: null,
    landing: null,
    source: null,
    lastError: null,
    createdAt,
    updatedAt: now - 6 * 60 * minute,
    ...more,
  };
}

function session(
  workspaceId: string,
  state: Session["state"],
  updatedAt = now - 30 * minute,
  id = workspaceId.replace("1a", "5e"),
): Session {
  return {
    id,
    projectId: "loom",
    workspaceId,
    kind: "chat",
    title: "A thread",
    agent: "claude",
    state,
    permissionMode: "ask",
    lastTurn: state === "idle" ? { verdict: "success", at: updatedAt } : null,
    createdAt: 0,
    updatedAt,
  };
}

const run = (kind: "setup" | "check", state: "passed" | "failed", exitCode: number | null) => ({
  id: "0c000000-0000-4000-8000-000000000001",
  kind,
  command: kind === "setup" ? "pnpm install" : "pnpm check",
  state,
  exitCode,
  output: "",
  startedAt: 0,
  endedAt: 1,
});

const landing = {
  route: "pr" as const,
  commit: "abc1234",
  prUrl: "https://github.com/example/loom/pull/12",
  checkOverride: null,
  at: now - 2 * 24 * 60 * minute,
  note: null,
};

const workspaces: Workspace[] = [
  workspace(ids.needsYou, "Tidy the README", 6),
  workspace(ids.working, "Make the Chat view fit a phone", 5),
  workspace(ids.idle, "Rename the Chat page", 4, { check: run("check", "passed", 0) }),
  workspace(
    ids.threads,
    "Make the checkout faster when the repository holds thousands of files",
    3,
    { check: run("check", "failed", 1) },
  ),
  workspace(ids.settingUp, "Add a Linux build", 7, { state: "setting-up", sessionId: null }),
  workspace(ids.setupFailed, "Split the server entry", 2, {
    state: "setup-failed",
    sessionId: null,
    setup: run("setup", "failed", 1),
  }),
  workspace(ids.landed, "Fix the flaky test", 1, {
    state: "closed",
    landing,
    updatedAt: now - 2 * 24 * 60 * minute,
  }),
  workspace(ids.closed, "Try a new palette", 1, {
    state: "closed",
    updatedAt: now - 3 * 24 * 60 * minute,
  }),
  workspace(ids.failed, "Bump Electron", 1, {
    state: "failed",
    worktree: null,
    sessionId: null,
    updatedAt: now - 5 * 24 * 60 * minute,
  }),
  workspace(ids.docs, "Read the sidebar code", 1, {
    projectId: "docs",
    updatedAt: now - 26 * 60 * minute,
  }),
];

const sessions: Session[] = [
  session(ids.needsYou, "needs-you"),
  session(ids.needsYou, "idle", now - 40 * minute, "5e000000-0000-4000-8000-0000000000b1"),
  session(ids.working, "working"),
  session(ids.idle, "idle", now - 5 * minute),
  session(ids.threads, "idle", now - 2 * 60 * minute),
  session(ids.threads, "idle", now - 3 * 60 * minute, "5e000000-0000-4000-8000-0000000000b2"),
  session(ids.threads, "idle", now - 4 * 60 * minute, "5e000000-0000-4000-8000-0000000000b3"),
  { ...session(ids.docs, "idle", now - 26 * 60 * minute), projectId: "docs" },
];

function seedTree(queryClient: QueryClient) {
  queryClient.setQueryData(projectsQuery.queryKey, [...sampleProjects, dotfiles]);
  queryClient.setQueryData(workspacesQuery.queryKey, workspaces);
  queryClient.setQueryData(sessionsQuery.queryKey, sessions);
}

const meta = preview.meta({
  component: WorkspaceTree,
  parameters: { layout: "fullscreen" },
  render: () => (
    <div className="h-svh w-[300px] border-r">
      <WorkspaceTree />
    </div>
  ),
  beforeEach: [
    seeded(seedTree),
    // The tree's fold, Closed groups and Tab stop live in a module store.
    () =>
      useTreeStore.setState({
        folded: [],
        closedOpen: [],
        current: null,
        dragging: null,
        dropAt: null,
      }),
  ],
});

const loomList = (canvas: ReturnType<typeof within>) =>
  canvas.findByRole("list", { name: "loom-reimagined's Workspaces" });
const titles = async (canvas: ReturnType<typeof within>) =>
  within(await loomList(canvas))
    .getAllByRole("link")
    .map((link) => link.getAttribute("title"));

/**
 * Each state: a mark when it needs you, its agent works or it is ready to land,
 * a pill when it failed, a spinner while Loom works on it, else an age.
 */
export const Default = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: "Projects" })).toBeVisible();
    const list = await loomList(canvas);
    await expect(within(list).getAllByRole("listitem")).toHaveLength(6);
    // A new Workspace is on top: Add a Linux build is the newest.
    await expect((await titles(canvas))[0]).toBe("Add a Linux build");
    for (const name of ["Needs you", "Working", "Ready to land", "Running setup"]) {
      await expect(within(list).getByRole("img", { name })).toBeVisible();
    }
    await expect(within(list).getByText("Setup failed")).toBeVisible();
    await expect(within(list).getByText("Idle · 3 threads · Check failed")).toBeVisible();
    await expect(within(list).getByText("Waiting on you · 2 threads")).toBeVisible();
    // An empty Project keeps its row, with nothing to fold.
    await expect(canvas.getByRole("link", { name: "dotfiles" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Hide dotfiles's Workspaces" })).toBeNull();
  },
});

/** Closed Workspaces wait in a folded group at the foot of their Project. */
export const ClosedGroupOpen = meta.story({
  play: async ({ canvas }) => {
    const toggle = await canvas.findByRole("button", { name: "Closed · 3" });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    const closed = canvas.getByRole("list", { name: "loom-reimagined's closed Workspaces" });
    await expect(within(closed).getAllByRole("link")).toHaveLength(3);
    await expect(within(closed).getByText("Landed through PR")).toBeVisible();
  },
});

/** Collapse all folds every Project with Workspaces; Expand all brings them back. */
export const AllFolded = meta.story({
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Collapse all" }));
    await expect(canvas.getByRole("link", { name: "loom-reimagined" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await expect(canvas.queryByRole("list", { name: "loom-reimagined's Workspaces" })).toBeNull();
    // It stays shown while it has focus, once its fade-in ends.
    await waitFor(() => expect(canvas.getByRole("button", { name: "Expand all" })).toBeVisible());
  },
});

/** One Tab stop; arrows move, fold and unfold; Alt+↓ moves a Workspace down. */
export const FromTheKeyboard = meta.story({
  play: async ({ canvas }) => {
    await loomList(canvas);
    // Before any focus, the first item holds the Tab stop.
    await waitFor(() =>
      expect(canvasTabStops(canvas)).toEqual([
        canvas.getByRole("link", { name: "loom-reimagined" }),
      ]),
    );
    canvas.getByRole("link", { name: "loom-reimagined" }).focus();
    await userEvent.keyboard("{ArrowDown}");
    await expect(document.activeElement).toHaveAttribute("title", "Add a Linux build");
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await waitFor(async () =>
      expect((await titles(canvas)).slice(0, 2)).toEqual(["Tidy the README", "Add a Linux build"]),
    );
    await expect(document.activeElement).toHaveAttribute("title", "Add a Linux build");
    await userEvent.keyboard("{ArrowLeft}");
    await expect(document.activeElement).toBe(
      canvas.getByRole("link", { name: "loom-reimagined" }),
    );
    await userEvent.keyboard("{ArrowLeft}");
    await expect(document.activeElement).toHaveAttribute("aria-expanded", "false");
    await userEvent.keyboard("{ArrowRight}");
    await expect(document.activeElement).toHaveAttribute("aria-expanded", "true");
    // Only one item in the tree is a Tab stop: the one used last, after a click too.
    await expect(canvasTabStops(canvas)).toHaveLength(1);
    await userEvent.click(canvas.getByRole("button", { name: "Closed · 3" }));
    await expect(canvasTabStops(canvas)).toEqual([
      canvas.getByRole("button", { name: "Closed · 3" }),
    ]);
  },
});

function canvasTabStops(canvas: ReturnType<typeof within>) {
  const tree = canvas.getByRole("navigation", { name: "Workspaces" });
  return [...tree.querySelectorAll("[data-tree-item]")].filter(
    (item) => (item as HTMLElement).tabIndex === 0,
  );
}

/** Dragging a card onto another's lower half drops it just below; the order is kept. */
export const DraggingAWorkspace = meta.story({
  play: async ({ canvas }) => {
    const list = await loomList(canvas);
    const items = within(list).getAllByRole("listitem");
    const dragged = items[0]!;
    const target = items[2]!;
    const dataTransfer = new DataTransfer();
    fireEvent.dragStart(dragged, { dataTransfer });
    const box = target.getBoundingClientRect();
    fireEvent.dragOver(target, { dataTransfer, clientY: box.bottom - 2 });
    fireEvent.drop(target, { dataTransfer, clientY: box.bottom - 2 });
    fireEvent.dragEnd(dragged, { dataTransfer });
    await waitFor(async () =>
      expect((await titles(canvas)).slice(0, 3)).toEqual([
        "Tidy the README",
        "Make the Chat view fit a phone",
        "Add a Linux build",
      ]),
    );
  },
});

/** A card's right-click menu: what it can't do now is listed, disabled, with why. */
export const ACardsMenu = meta.story({
  play: async ({ canvas }) => {
    const card = within(await loomList(canvas)).getByRole("link", { name: /Tidy the README/ });
    fireEvent.contextMenu(card);
    const menu = await within(document.body).findByRole("menu", {
      name: "Tidy the README actions",
    });
    await expect(within(menu).getByRole("menuitem", { name: /Copy branch name/ })).toBeEnabled();
    await expect(within(menu).getByRole("menuitem", { name: /^Land…/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expect(menu).toHaveTextContent("Landing waits until the agent's turn ends.");
    await userEvent.keyboard("{Escape}");
  },
});

/** A Project's `⋯` holds its actions, removal last and apart. */
export const AProjectsMenu = meta.story({
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "loom-reimagined actions" }));
    const menu = await within(document.body).findByRole("menu");
    const items = within(menu).getAllByRole("menuitem");
    await expect(items.map((item) => item.textContent)).toEqual([
      "New Workspace",
      "Move upIt's at the top.",
      "Move down",
      "Project settings",
      "Remove Project",
    ]);
    await userEvent.keyboard("{Escape}");
  },
});

/** No Projects yet: the tree offers to add one. */
export const NoProjects = meta.story({
  beforeEach: seeded((queryClient) => queryClient.setQueryData(projectsQuery.queryKey, [])),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/No Projects yet/)).toBeVisible();
  },
});

/** On a phone: taller rows, and the header's buttons always show. */
export const OnAPhone = meta.story({
  globals: { viewport: { value: "phone" } },
  render: () => (
    <div className="h-svh w-full">
      <WorkspaceTree />
    </div>
  ),
});
