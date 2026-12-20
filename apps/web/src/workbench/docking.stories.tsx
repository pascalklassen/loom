import type { NamedLayout, PanelParams, Session, WorkbenchLayout, Workspace } from "@loom/contract";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import preview from "../../.storybook/preview.tsx";
import { sampleSessions } from "../chats/chat-samples.ts";
import { draftKey, useDrafts } from "../files/drafts.ts";
import { seedCheckoutFiles } from "../files/file-samples.ts";
import { seedWorkspaceStream, workspacesQuery } from "../workspaces/workspaces-query.ts";
import { loomTabType } from "./drops.ts";
import { layoutQueryKey, namedLayoutsKey } from "./layout-query.ts";
import { panelId, panelTitle } from "./panel-kinds.ts";

// Arranging the workbench: tabs dragged onto a group's edge, its centre or
// between tabs; a group dragged by its grip; a divider double-clicked; focus
// mode; the menus that do what drags do; named layouts. The drags are native
// drag events with a real DataTransfer, as a browser sends them.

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
  source: null,
  lastError: null,
  createdAt: 1,
  updatedAt: 1,
};

/** A group of the main area: its id, its files' tabs, and its width. */
interface Group {
  id: string;
  files: string[];
  size: number;
}

/**
 * A stored layout: the left area (the workspace tree, with Files, Changes and
 * Threads behind it) and the main area's groups side by side. The first group
 * is the named main group. With `bottom`, an empty bottom area lies below the
 * main area, as in the default layout. With `older`, it is as a build before
 * the rails kept it: the tree alone on the left, and the Agent panel right.
 */
function layoutOf(groups: Group[], { bottom = false, older = false } = {}): WorkbenchLayout {
  const panels: WorkbenchLayout["dockview"]["panels"] = {};
  const add = (params: PanelParams) => {
    const id = panelId(params);
    panels[id] = { id, contentComponent: params.kind, title: panelTitle(params), params };
    return id;
  };
  const left = [add({ kind: "workspaces" })];
  if (older) add({ kind: "agent" });
  else for (const kind of ["files", "changes", "threads"] as const) left.push(add({ kind }));
  const leaves = groups.map(({ id, files, size }) => {
    const views = files.map((path) => add({ kind: "file", path }));
    return { type: "leaf", size, data: { id, views, activeView: views[0] } };
  });
  return {
    dockview: {
      grid: {
        root: {
          type: "branch",
          size: 700,
          data: [
            {
              type: "leaf",
              size: 240,
              data: { id: "tree", views: left, activeView: "workspaces", hideHeader: true },
            },
            ...(bottom
              ? [
                  {
                    type: "branch",
                    size: groups.reduce((sum, group) => sum + group.size, 0),
                    data: [
                      { type: "branch", size: 500, data: leaves },
                      { type: "leaf", size: 200, data: { id: "bottom", views: [] } },
                    ],
                  },
                ]
              : leaves),
            ...(older
              ? [
                  {
                    type: "leaf",
                    size: 320,
                    data: { id: "right", views: ["agent"], activeView: "agent" },
                  },
                ]
              : []),
          ],
        },
        width: 1200,
        height: 700,
        orientation: "HORIZONTAL",
      },
      panels,
      activeGroup: groups[0]?.id ?? "main",
    },
  };
}

/** The Workspace with this layout stored, its sample files, and these named layouts. */
function arranged(
  groups: Group[],
  named: NamedLayout[] = [],
  options: { bottom?: boolean; older?: boolean } = {},
) {
  return seeded((queryClient) => {
    queryClient.setQueryData(workspacesQuery.queryKey, [busy]);
    queryClient.setQueryData(layoutQueryKey(busy.id), layoutOf(groups, options));
    queryClient.setQueryData(namedLayoutsKey(), named);
    seedCheckoutFiles(queryClient, { workspaceId: busy.id });
  });
}

const meta = preview.meta({
  tags: ["ai-generated"],
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
  beforeEach: () => {
    // Drafts persist in the browser: each story starts without any and leaves none.
    useDrafts.setState({ drafts: {} });
    const unseed = seedWorkspaceStream({
      workspace: busy,
      output: { setup: "", check: "" },
      sessions: [],
    });
    return () => {
      unseed();
      useDrafts.setState({ drafts: {} });
    };
  },
});

const at = `/projects/loom/workspaces/${busy.id}`;
const slow = { timeout: 5000 };

/** The group whose active tab is `name`: dockview names a group's region after it. */
async function groupOf(canvasElement: HTMLElement, name: string): Promise<HTMLElement> {
  return within(canvasElement).findByRole("region", { name }, slow);
}

/** The tab names of a group, in their order in its strip. */
function tabsIn(group: HTMLElement): string[] {
  return within(group)
    .getAllByRole("tab")
    .map((tab) => tab.getAttribute("aria-label") ?? "");
}

/** Where a group's content is: the area a drop on its edge or centre lands in. */
function contentOf(group: HTMLElement): HTMLElement {
  const content = group.querySelector<HTMLElement>(".dv-content-container");
  if (!content) throw new Error("The group has no content area");
  return content;
}

function dragEvent(type: string, dataTransfer: DataTransfer, point = { x: 0, y: 0 }) {
  return new DragEvent(type, {
    bubbles: true,
    cancelable: true,
    composed: true,
    dataTransfer,
    clientX: point.x,
    clientY: point.y,
  });
}

/** Whether a drop zone is lit: the area a drop would fill, or the line between tabs. */
function dropZoneShown(canvasElement: HTMLElement): boolean {
  return [
    ...canvasElement.ownerDocument.querySelectorAll(
      ".dv-drop-target-selection, .dv-drop-target-anchor",
    ),
  ].some((zone) => zone.getBoundingClientRect().width > 0);
}

/**
 * Drags `source` onto `target` as a browser does: dragstart, dragenter and
 * dragover at a point given as a fraction of the target's box, then drop and
 * dragend. Says what the drag carried and whether a drop zone lit up first.
 */
function drag(source: Element, target: Element, fx: number, fy: number) {
  const dataTransfer = new DataTransfer();
  source.dispatchEvent(dragEvent("dragstart", dataTransfer));
  const box = target.getBoundingClientRect();
  const point = { x: box.left + box.width * fx, y: box.top + box.height * fy };
  target.dispatchEvent(dragEvent("dragenter", dataTransfer, point));
  target.dispatchEvent(dragEvent("dragover", dataTransfer, point));
  const lit = dropZoneShown(target as HTMLElement);
  const carried = { types: [...dataTransfer.types], tab: dataTransfer.getData(loomTabType) };
  target.dispatchEvent(dragEvent("drop", dataTransfer, point));
  source.dispatchEvent(dragEvent("dragend", dataTransfer, point));
  return { lit, carried };
}

/** Waits for the group's editor to have mounted. */
async function editorReady(group: HTMLElement) {
  await waitFor(() => {
    const surface = group.querySelector('[data-code-surface="file-view"]');
    expect(surface).toHaveAttribute("aria-busy", "false");
  }, slow);
}

/** Whether the group's editor fills its group's width: Monaco was laid out again. */
function editorFills(group: HTMLElement): boolean {
  const surface = group.querySelector('[data-code-surface="file-view"]');
  const editor = surface?.querySelector(".monaco-editor");
  if (!surface || !editor) return false;
  return Math.abs(editor.getBoundingClientRect().width - surface.getBoundingClientRect().width) < 2;
}

/**
 * A tab dropped on the right edge of its group splits it: the tab gets a new
 * group of its own, and its editor fills the new width. The drag carries
 * Loom's tab type, never bare text.
 */
export const EdgeDropSplits = meta.story({
  ...appAt(at),
  beforeEach: arranged([
    { id: "main", files: ["README.md", "docs/decisions/ui-and-editor.md"], size: 640 },
  ]),
  play: async ({ canvas, canvasElement }) => {
    const main = await groupOf(canvasElement, "README.md");
    await editorReady(main);
    const tab = within(main).getByRole("tab", { name: "ui-and-editor.md" });
    const { lit, carried } = drag(tab, contentOf(main), 0.95, 0.5);
    await expect(lit).toBe(true);
    await expect(carried.tab).toBe("file:docs/decisions/ui-and-editor.md");
    await expect(carried.types).not.toContain("text/plain");

    const split = await groupOf(canvasElement, "ui-and-editor.md");
    await expect(tabsIn(split)).toEqual(["ui-and-editor.md"]);
    await expect(tabsIn(await groupOf(canvasElement, "README.md"))).toEqual(["README.md"]);
    // The new group is to the right of the old one.
    await expect(split.getBoundingClientRect().left).toBeGreaterThan(
      canvas.getByRole("region", { name: "README.md" }).getBoundingClientRect().left,
    );
    await waitFor(() => expect(editorFills(split)).toBe(true), slow);
    // The new layout is saved once it has held still (500 ms), and taken.
    await new Promise((resolve) => setTimeout(resolve, 800));
    await expect(
      within(canvasElement.ownerDocument.body).queryByText(/Couldn't save the layout/),
    ).toBeNull();
  },
});

/** A tab dropped on the centre of another group joins that group. */
export const CentreDropJoins = meta.story({
  ...appAt(at),
  beforeEach: arranged([
    { id: "main", files: ["README.md"], size: 420 },
    { id: "side", files: ["docs/decisions/ui-and-editor.md", ".gitignore"], size: 420 },
  ]),
  play: async ({ canvasElement }) => {
    const main = await groupOf(canvasElement, "README.md");
    const side = await groupOf(canvasElement, "ui-and-editor.md");
    const { lit } = drag(
      within(side).getByRole("tab", { name: ".gitignore" }),
      contentOf(main),
      0.5,
      0.5,
    );
    await expect(lit).toBe(true);
    await waitFor(async () =>
      expect(tabsIn(await groupOf(canvasElement, ".gitignore"))).toEqual([
        "README.md",
        ".gitignore",
      ]),
    );
    await expect(tabsIn(await groupOf(canvasElement, "ui-and-editor.md"))).toEqual([
      "ui-and-editor.md",
    ]);
  },
});

/** A tab dropped on the front half of another tab goes before it; a line shows where. */
export const DropBetweenTabsReorders = meta.story({
  ...appAt(at),
  beforeEach: arranged([
    {
      id: "main",
      files: ["README.md", "docs/decisions/ui-and-editor.md", ".gitignore"],
      size: 640,
    },
  ]),
  play: async ({ canvasElement }) => {
    const main = await groupOf(canvasElement, "README.md");
    const { lit } = drag(
      within(main).getByRole("tab", { name: ".gitignore" }),
      within(main).getByRole("tab", { name: "README.md" }),
      0.25,
      0.5,
    );
    await expect(lit).toBe(true);
    await waitFor(() =>
      expect(tabsIn(main)).toEqual([".gitignore", "README.md", "ui-and-editor.md"]),
    );
  },
});

/** A group dragged by its grip onto another group's left edge moves there, tabs and all. */
export const DraggingAGroupByItsGrip = meta.story({
  ...appAt(at),
  beforeEach: arranged([
    { id: "main", files: ["README.md"], size: 420 },
    { id: "side", files: ["docs/decisions/ui-and-editor.md", ".gitignore"], size: 420 },
  ]),
  play: async ({ canvasElement }) => {
    const main = await groupOf(canvasElement, "README.md");
    const side = await groupOf(canvasElement, "ui-and-editor.md");
    const grip = side.querySelector("[data-group-grip]");
    await expect(grip).not.toBeNull();
    const { lit } = drag(grip!, contentOf(main), 0.05, 0.5);
    await expect(lit).toBe(true);
    await waitFor(async () => {
      const moved = await groupOf(canvasElement, "ui-and-editor.md");
      const left = await groupOf(canvasElement, "README.md");
      expect(moved.getBoundingClientRect().left).toBeLessThan(left.getBoundingClientRect().left);
      expect(tabsIn(moved)).toEqual(["ui-and-editor.md", ".gitignore"]);
    });
  },
});

/** Whether the element takes room on screen: dockview hides a group by giving it none. */
const shown = (element: Element) => element.getBoundingClientRect().width > 0;

/**
 * Focus fills the workbench with one group; Esc leaves it. Alt F does both
 * from the keyboard.
 */
export const FocusMode = meta.story({
  ...appAt(at),
  beforeEach: arranged([
    { id: "main", files: ["README.md", "docs/decisions/ui-and-editor.md"], size: 640 },
  ]),
  play: async ({ canvas, canvasElement }) => {
    const main = await groupOf(canvasElement, "README.md");
    const tree = await canvas.findByRole("navigation", { name: "Workspaces" }, slow);
    const focus = within(main).getByRole("button", { name: "Focus group" });
    await userEvent.click(focus);
    await waitFor(() => expect(shown(tree)).toBe(false));
    await expect(within(main).getByRole("button", { name: "Focus group" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(shown(tree)).toBe(true));

    within(main).getByRole("tab", { name: "README.md" }).focus();
    await userEvent.keyboard("{Alt>}f{/Alt}");
    await waitFor(() => expect(shown(tree)).toBe(false));
    await userEvent.keyboard("{Alt>}f{/Alt}");
    await waitFor(() => expect(shown(tree)).toBe(true));
  },
});

const width = (group: HTMLElement) => group.getBoundingClientRect().width;

/** Double-clicking the divider between two groups makes them the same width. */
export const EqualizingASplit = meta.story({
  ...appAt(at),
  beforeEach: arranged([
    { id: "main", files: ["README.md"], size: 600 },
    { id: "side", files: ["docs/decisions/ui-and-editor.md"], size: 200 },
  ]),
  play: async ({ canvasElement }) => {
    const main = await groupOf(canvasElement, "README.md");
    const side = await groupOf(canvasElement, "ui-and-editor.md");
    await expect(width(main) - width(side)).toBeGreaterThan(50);
    const edge = main.getBoundingClientRect().right;
    const divider = [...canvasElement.querySelectorAll<HTMLElement>(".dv-sash")].find((sash) => {
      const box = sash.getBoundingClientRect();
      return box.height > 0 && Math.abs(box.left + box.width / 2 - edge) < 6;
    });
    await expect(divider).toBeDefined();
    await userEvent.dblClick(divider!);
    await waitFor(() => expect(Math.abs(width(main) - width(side))).toBeLessThan(3));
  },
});

/** Opens the tab menu of `name` with a right-click. */
async function tabMenu(group: HTMLElement, name: string) {
  const tab = within(group).getByRole("tab", { name });
  await userEvent.pointer({ keys: "[MouseRight]", target: within(tab).getByText(name) });
  return within(group.ownerDocument.body).findByRole("menu", { name: `${name} menu` });
}

/**
 * The menus do what drags do: Split right splits a tab off, the group's
 * Join group brings it back, and Move tab left reorders.
 */
export const MenusDoWhatDragsDo = meta.story({
  ...appAt(at),
  beforeEach: arranged([
    { id: "main", files: ["README.md", "docs/decisions/ui-and-editor.md"], size: 640 },
  ]),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const main = await groupOf(canvasElement, "README.md");
    await userEvent.click(
      within(await tabMenu(main, "ui-and-editor.md")).getByRole("menuitem", {
        name: "Split right",
      }),
    );
    const split = await groupOf(canvasElement, "ui-and-editor.md");
    await expect(tabsIn(split)).toEqual(["ui-and-editor.md"]);

    await userEvent.click(within(split).getByRole("button", { name: "Group menu" }));
    await userEvent.click(await body.findByRole("menuitem", { name: "Join group" }));
    await userEvent.click(await body.findByRole("menuitem", { name: "On the left" }));
    const joined = await groupOf(canvasElement, "ui-and-editor.md");
    await waitFor(() => expect(tabsIn(joined)).toEqual(["README.md", "ui-and-editor.md"]));

    await userEvent.click(
      within(await tabMenu(joined, "ui-and-editor.md")).getByRole("menuitem", {
        name: "Move tab left",
      }),
    );
    await waitFor(() => expect(tabsIn(joined)).toEqual(["ui-and-editor.md", "README.md"]));
  },
});

/** A layout the person saved: Settings beside the tree, nothing else. */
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

const draftText = 'export const app = "loom, edited";\n';

/** Picks `item` in the layout menu, inside `submenu` when it is given. */
async function fromLayoutMenu(canvasElement: HTMLElement, item: string, submenu?: string) {
  const body = within(canvasElement.ownerDocument.body);
  await userEvent.click(within(canvasElement).getByRole("button", { name: "Layout menu" }));
  if (submenu) await userEvent.click(await body.findByRole("menuitem", { name: submenu }));
  await userEvent.click(await body.findByRole("menuitem", { name: item }));
}

/**
 * Restoring a named layout, then the default one, rearranges the workbench
 * but keeps the tab with unsaved changes open, and the draft as it was.
 */
export const RestoringKeepsDrafts = meta.story({
  ...appAt(`${at}?tab=file:src/app.ts`),
  beforeEach: (context) => {
    arranged([{ id: "main", files: ["README.md", "src/app.ts"], size: 640 }], [review])(context);
    useDrafts.getState().edit(draftKey(busy.id, "src/app.ts"), draftText, "0".repeat(64));
  },
  play: async ({ canvas, canvasElement }) => {
    await canvas.findByRole("tab", { name: "app.ts" }, slow);
    await fromLayoutMenu(canvasElement, "Review", "Restore layout");
    await expect(await canvas.findByRole("tab", { name: "Settings" }, slow)).toBeVisible();
    await expect(canvas.queryByRole("tab", { name: "README.md" })).toBeNull();
    await expect(canvas.queryByRole("tab", { name: "Agent" })).toBeNull();
    await expect(canvas.getByRole("tab", { name: "app.ts" })).toHaveAccessibleDescription(
      "Unsaved changes",
    );

    await fromLayoutMenu(canvasElement, "Default layout");
    await waitFor(() => expect(canvas.queryByRole("tab", { name: "Settings" })).toBeNull());
    await expect(
      within(canvas.getByRole("navigation", { name: "Left rail" })).getByRole("button", {
        name: "Workspaces",
      }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(canvas.getByRole("tab", { name: "app.ts" })).toBeVisible();
    await expect(useDrafts.getState().drafts[draftKey(busy.id, "src/app.ts")]?.content).toBe(
      draftText,
    );
  },
});

/**
 * Save layout asks for a name; Save waits for one, and a name in use says
 * it replaces that layout.
 */
export const SavingALayout = meta.story({
  ...appAt(at),
  beforeEach: arranged([{ id: "main", files: ["README.md"], size: 640 }], [review]),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await groupOf(canvasElement, "README.md");
    await fromLayoutMenu(canvasElement, "Save layout…");
    const dialog = await body.findByRole("dialog", { name: "Save the layout" });
    const save = within(dialog).getByRole("button", { name: "Save" });
    await expect(save).toBeDisabled();
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Name" }), "Review");
    await expect(save).toBeEnabled();
    await expect(dialog).toHaveTextContent("This replaces the layout named Review.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
  },
});

/** Presses a chord with Alt (and Shift) held; `key` names the key by position, e.g. `[BracketRight]`. */
async function alt(key: string, shift = false) {
  await userEvent.keyboard(shift ? `{Alt>}{Shift>}${key}{/Shift}{/Alt}` : `{Alt>}${key}{/Alt}`);
}

/** Whether the keyboard is inside a group. */
const holdsFocus = (group: HTMLElement) => group.contains(group.ownerDocument.activeElement);

/**
 * Relay's tab keys: Alt ] and Alt [ show the next and previous tab (wrapping),
 * Shift Alt [ moves the tab left as a drop between tabs does, and Alt W
 * closes it.
 */
export const TabsFromTheKeyboard = meta.story({
  ...appAt(at),
  beforeEach: arranged([
    {
      id: "main",
      files: ["README.md", "docs/decisions/ui-and-editor.md", ".gitignore"],
      size: 640,
    },
  ]),
  play: async ({ canvasElement }) => {
    const main = await groupOf(canvasElement, "README.md");
    await editorReady(main);
    within(main).getByRole("tab", { name: "README.md" }).focus();

    await alt("[BracketRight]");
    await waitFor(() =>
      expect(within(main).getByRole("tab", { name: "ui-and-editor.md" })).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
    await expect(holdsFocus(main)).toBe(true);
    await alt("[BracketLeft]");
    await alt("[BracketLeft]");
    await waitFor(() =>
      expect(within(main).getByRole("tab", { name: ".gitignore" })).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );

    await alt("[BracketLeft]", true);
    await waitFor(() =>
      expect(tabsIn(main)).toEqual(["README.md", ".gitignore", "ui-and-editor.md"]),
    );

    await alt("w");
    await waitFor(() => expect(tabsIn(main)).toEqual(["README.md", "ui-and-editor.md"]));
  },
});

/**
 * Alt \ splits the tab off to the right, Shift Alt , moves it back into the
 * previous group as a drop on its centre does, Shift Alt \ splits it down,
 * and Alt , and Alt . move the keyboard between groups.
 */
export const SplittingFromTheKeyboard = meta.story({
  ...appAt(at),
  beforeEach: arranged([
    { id: "main", files: ["README.md", "docs/decisions/ui-and-editor.md"], size: 640 },
  ]),
  play: async ({ canvasElement }) => {
    const main = await groupOf(canvasElement, "README.md");
    await editorReady(main);
    within(main).getByRole("tab", { name: "README.md" }).focus();

    await alt("[Backslash]");
    const right = await groupOf(canvasElement, "README.md");
    const left = await groupOf(canvasElement, "ui-and-editor.md");
    await expect(right).not.toBe(left);
    await expect(tabsIn(right)).toEqual(["README.md"]);
    await expect(right.getBoundingClientRect().left).toBeGreaterThan(
      left.getBoundingClientRect().left,
    );

    await alt("[Comma]", true);
    const joined = await groupOf(canvasElement, "README.md");
    await waitFor(() => expect(tabsIn(joined)).toEqual(["ui-and-editor.md", "README.md"]));

    await alt("[Backslash]", true);
    await waitFor(async () => {
      const below = await groupOf(canvasElement, "README.md");
      const above = await groupOf(canvasElement, "ui-and-editor.md");
      expect(below.getBoundingClientRect().top).toBeGreaterThan(above.getBoundingClientRect().top);
    });
    const below = await groupOf(canvasElement, "README.md");
    const above = await groupOf(canvasElement, "ui-and-editor.md");

    await alt("[Comma]");
    await waitFor(() => expect(holdsFocus(above)).toBe(true));
    await alt("[Period]");
    await waitFor(() => expect(holdsFocus(below)).toBe(true));
  },
});

/**
 * Above an empty bottom area, as in the default layout, Shift Alt , still
 * moves a split-off tab back into the group it came from: an empty group
 * holds no tab to join.
 */
export const JoiningAboveTheBottomArea = meta.story({
  ...appAt(at),
  beforeEach: arranged(
    [{ id: "main", files: ["README.md", "docs/decisions/ui-and-editor.md"], size: 640 }],
    [],
    { bottom: true },
  ),
  play: async ({ canvasElement }) => {
    const main = await groupOf(canvasElement, "README.md");
    await editorReady(main);
    await groupOf(canvasElement, "Bottom area");
    within(main).getByRole("tab", { name: "README.md" }).focus();

    await alt("[Backslash]");
    await waitFor(async () =>
      expect(tabsIn(await groupOf(canvasElement, "README.md"))).toEqual(["README.md"]),
    );
    await alt("[Comma]", true);
    await waitFor(async () =>
      expect(tabsIn(await groupOf(canvasElement, "README.md"))).toEqual([
        "ui-and-editor.md",
        "README.md",
      ]),
    );
  },
});

/** Alt E and Alt G bring the Files and Changes panels back; Alt N and Alt P do nothing yet. */
export const PanelsFromTheKeyboard = meta.story({
  ...appAt(at),
  beforeEach: arranged([{ id: "main", files: ["README.md"], size: 640 }]),
  play: async ({ canvas, canvasElement }) => {
    await groupOf(canvasElement, "README.md");
    // The left rail marks the left area's panel that shows.
    const rail = within(canvas.getByRole("navigation", { name: "Left rail" }));
    await expect(rail.getByRole("button", { name: "Files" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await alt("e");
    await waitFor(() =>
      expect(rail.getByRole("button", { name: "Files" })).toHaveAttribute("aria-pressed", "true"),
    );
    await alt("g");
    await waitFor(() =>
      expect(rail.getByRole("button", { name: "Changes" })).toHaveAttribute("aria-pressed", "true"),
    );
    await alt("n");
    await alt("p");
    await expect(canvas.queryByRole("tab", { name: "Note" })).toBeNull();
    await expect(canvas.queryByRole("tab", { name: "Preview" })).toBeNull();
  },
});

/** Alt W on a tab with unsaved changes asks first, as its close mark does. */
export const ClosingADraftFromTheKeyboard = meta.story({
  ...appAt(`${at}?tab=file:src/app.ts`),
  beforeEach: (context) => {
    arranged([{ id: "main", files: ["README.md", "src/app.ts"], size: 640 }])(context);
    useDrafts.getState().edit(draftKey(busy.id, "src/app.ts"), draftText, "0".repeat(64));
  },
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const tab = await canvas.findByRole("tab", { name: "app.ts" }, slow);
    await waitFor(() => expect(tab).toHaveAttribute("aria-selected", "true"));
    tab.focus();
    await alt("w");
    const asking = await body.findByRole("dialog", { name: "Save your changes to app.ts?" });
    await userEvent.click(within(asking).getByRole("button", { name: "Cancel" }));
    await expect(canvas.getByRole("tab", { name: "app.ts" })).toBeVisible();
  },
});

/**
 * A layout an older build kept, with the Agent panel on the right and the tree
 * alone on the left: it opens without the Agent panel, whose threads are tabs
 * now, and the left rail switches its area.
 */
export const AnOlderLayout = meta.story({
  ...appAt(at),
  beforeEach: arranged([{ id: "main", files: ["README.md"], size: 640 }], [], { older: true }),
  play: async ({ canvas, canvasElement }) => {
    await groupOf(canvasElement, "README.md");
    await expect(canvas.queryByRole("tab", { name: "Agent" })).toBeNull();
    const rail = within(canvas.getByRole("navigation", { name: "Left rail" }));
    await userEvent.click(rail.getByRole("button", { name: "Threads" }));
    await expect(rail.getByRole("button", { name: "Threads" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(await canvas.findByRole("button", { name: "New thread" }, slow)).toBeVisible();
  },
});
