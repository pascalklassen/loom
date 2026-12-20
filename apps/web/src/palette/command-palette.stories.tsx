import type { NamedLayout, Session, Workspace } from "@loom/contract";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import preview from "../../.storybook/preview.tsx";
import { sampleSessions } from "../chats/chat-samples.ts";
import { seedCheckoutFiles } from "../files/file-samples.ts";
import { seedGit, mixedStatus } from "../git/git-samples.ts";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { usePaletteStore } from "./palette-store.ts";
import { useLayoutCommands } from "../workbench/layout-commands.ts";
import { layoutQueryKey, namedLayoutsKey } from "../workbench/layout-query.ts";
import { useTreeStore } from "../workbench/tree-store.ts";
import { useWorkspaceCommands } from "../workspaces/workspace-commands.ts";
import { seedWorkspaceStream, workspacesQuery } from "../workspaces/workspaces-query.ts";

// The palette (Mod+K) in the whole app at a Workspace: places, the
// Workspace's files and changes, the panels, and the workbench's commands
// with their shortcuts spelled for this platform.

const idle = sampleSessions[1] as Session;

const workspace: Workspace = {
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
  source: null,
  lastError: null,
  createdAt: 1,
  updatedAt: 1,
};

/** A layout the person saved: Settings beside the tree. */
const review: NamedLayout = {
  name: "Review",
  savedAt: 1,
  layout: {
    dockview: {
      grid: {
        root: {
          type: "branch",
          size: 700,
          data: [
            {
              type: "leaf",
              size: 240,
              data: {
                id: "tree",
                views: ["workspaces"],
                activeView: "workspaces",
                hideHeader: true,
              },
            },
            {
              type: "leaf",
              size: 960,
              data: { id: "main", views: ["settings"], activeView: "settings" },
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
      },
      activeGroup: "main",
    },
  },
};

const meta = preview.meta({
  tags: ["ai-generated"],
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
  beforeEach: () => {
    // Stores outlive a story: each one starts with the palette and the dialogs closed.
    usePaletteStore.setState({ open: false });
    useTreeStore.setState({ adding: false, startingIn: null });
    useLayoutCommands.setState({ saving: false });
    useWorkspaceCommands.setState({ landing: null, closing: null });
    return seedWorkspaceStream({ workspace, output: { setup: "", check: "" }, sessions: [] });
  },
});

/** The Workspace with the default layout, its sample files, some changes and one named layout. */
const atTheWorkspace = seeded((queryClient) => {
  queryClient.setQueryData(workspacesQuery.queryKey, [workspace]);
  queryClient.setQueryData(layoutQueryKey(workspace.id), null);
  queryClient.setQueryData(namedLayoutsKey(), [review]);
  seedCheckoutFiles(queryClient, { workspaceId: workspace.id });
  seedGit(queryClient, workspace.id, mixedStatus);
});

const at = `/projects/loom/workspaces/${workspace.id}`;
const slow = { timeout: 5000 };
const mod = () => (detectPlatform() === "mac" ? "Meta" : "Control");

/** Opens the palette with Mod+K once the workbench shows. */
async function openPalette(canvasElement: HTMLElement) {
  await within(canvasElement).findByRole("navigation", { name: "Workspaces" }, slow);
  await userEvent.keyboard(`{${mod()}>}k{/${mod()}}`);
  return within(canvasElement.ownerDocument.body).findByRole("dialog", {
    name: "Search places and actions",
  });
}

/** The palette's headings, in order. */
function headings(dialog: HTMLElement): string[] {
  return [...dialog.querySelectorAll("[cmdk-group-heading]")].map((heading) =>
    (heading.textContent ?? "").trim(),
  );
}

/**
 * The palette lists the places, the panels with Relay's keys, the tab and
 * group commands with their chips, the layout menu's commands and the
 * named layouts.
 */
export const EveryCommand = meta.story({
  ...appAt(`${at}?tab=file:src/app.ts`),
  beforeEach: atTheWorkspace,
  play: async ({ canvasElement }) => {
    const dialog = await openPalette(canvasElement);
    await expect(headings(dialog)).toEqual([
      "Places",
      "Panels",
      "Tabs",
      "Groups",
      "Layout",
      "Workspaces",
      "Go",
      "Theme",
    ]);
    const platform = detectPlatform();
    const option = (name: string) =>
      within(dialog).getByRole("option", { name: new RegExp(`^${name}( |$)`) });
    await expect(option("Show the Files panel")).toHaveTextContent(formatChord("Alt+E", platform));
    await expect(option("Show the Changes panel")).toHaveTextContent(
      formatChord("Alt+G", platform),
    );
    await expect(option("Show the Threads panel")).toHaveTextContent(
      formatChord("Alt+A", platform),
    );
    await expect(option("Close the tab")).toHaveTextContent(formatChord("Alt+W", platform));
    await expect(option("Pin the tab")).toBeVisible();
    await expect(option("Focus the next group")).toHaveTextContent(
      formatChord("Alt+Period", platform),
    );
    // The default layout has one editor group: no other for a tab to move to.
    await expect(
      within(dialog).queryByRole("option", { name: /^Move the tab to the next group( |$)/ }),
    ).toBeNull();
    await expect(option("Use the default layout")).toBeVisible();
    await expect(option("Restore the layout Review")).toBeVisible();
    await expect(option("New Workspace")).toBeVisible();
  },
});

/**
 * Typing finds the Workspace's files and its changed files; Enter opens the
 * file's tab.
 */
export const FindingAFile = meta.story({
  ...appAt(at),
  beforeEach: atTheWorkspace,
  play: async ({ canvas, canvasElement }) => {
    const dialog = await openPalette(canvasElement);
    await expect(within(dialog).queryByRole("group", { name: "Files" })).toBeNull();
    await userEvent.keyboard("count-lines");
    await expect(
      await within(dialog).findByRole("option", { name: /^count-lines\.ts\s*src$/ }),
    ).toBeVisible();
    await expect(
      within(dialog).getByRole("option", { name: /^count-lines\.ts · Diff\s*src$/ }),
    ).toBeVisible();
    await userEvent.click(within(dialog).getByRole("option", { name: /^count-lines\.ts\s*src$/ }));
    await waitFor(() =>
      expect(canvas.getByRole("tab", { name: "count-lines.ts" })).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
  },
});

/** A command chosen in the palette runs once it has closed: Changes comes to the front. */
export const RunningACommand = meta.story({
  ...appAt(at),
  beforeEach: atTheWorkspace,
  play: async ({ canvas, canvasElement }) => {
    const dialog = await openPalette(canvasElement);
    await userEvent.keyboard("Show the Changes panel");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    // The left rail marks the left area's panel that shows.
    await waitFor(() =>
      expect(
        within(canvas.getByRole("navigation", { name: "Left rail" })).getByRole("button", {
          name: "Changes",
        }),
      ).toHaveAttribute("aria-pressed", "true"),
    );
  },
});

/** A named layout restores from the palette, as from the layout menu. */
export const RestoringALayout = meta.story({
  ...appAt(at),
  beforeEach: atTheWorkspace,
  play: async ({ canvas, canvasElement }) => {
    const dialog = await openPalette(canvasElement);
    await userEvent.click(
      within(dialog).getByRole("option", { name: "Restore the layout Review" }),
    );
    await expect(await canvas.findByRole("tab", { name: "Settings" }, slow)).toBeVisible();
    await expect(canvas.queryByRole("tab", { name: "Agent" })).toBeNull();
  },
});

/** New workspace opens the workspace tree's dialog for the Project the person is in. */
export const StartingAWorkspace = meta.story({
  ...appAt(at),
  beforeEach: atTheWorkspace,
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const dialog = await openPalette(canvasElement);
    await userEvent.click(within(dialog).getByRole("option", { name: /^New Workspace/ }));
    const opened = await body.findByRole("dialog", { name: "New Workspace" });
    await expect(
      within(opened).getByRole("button", { name: "Project: loom-reimagined" }),
    ).toBeVisible();
  },
});

/** `#12` typed into the palette offers a Workspace made from it, with `#12` already searched for. */
export const StartingAWorkspaceFromAnIssue = meta.story({
  ...appAt(at),
  beforeEach: atTheWorkspace,
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const dialog = await openPalette(canvasElement);
    await userEvent.keyboard("#12");
    await expect(within(dialog).getByRole("combobox")).toHaveValue("#12");
    await userEvent.click(
      await within(dialog).findByRole("option", { name: "New Workspace from #12" }),
    );
    const opened = await body.findByRole("dialog", { name: "New Workspace" });
    await expect(within(opened).getByRole("textbox", { name: "Create from" })).toHaveValue("#12");
  },
});

/**
 * The Workspace's own actions: Land opens the Land dialog in the Changes
 * panel; one the Workspace can't take now is listed disabled, saying why.
 */
export const WorkspaceActions = meta.story({
  ...appAt(at),
  beforeEach: atTheWorkspace,
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const dialog = await openPalette(canvasElement);
    const runCheck = within(dialog).getByRole("option", { name: /^Run the check/ });
    await expect(runCheck).toHaveAttribute("aria-disabled", "true");
    await expect(runCheck).toHaveTextContent(
      "The Project has no check command: set one in Settings.",
    );
    const land = within(dialog).getByRole("option", { name: /^Land the Workspace…/ });
    await expect(land).not.toHaveAttribute("aria-disabled", "true");
    await userEvent.click(land);
    await expect(await body.findByRole("dialog", { name: "Land on main" }, slow)).toBeVisible();
  },
});
