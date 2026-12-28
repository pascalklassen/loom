import type { Session, Workspace } from "@loom/contract";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { sampleWorkspaceChats, sampleWorkspaceId } from "../chats/chat-samples.ts";
import { useComposerStore } from "../chats/composer-store.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { peekMonaco } from "../code/monaco.ts";
import { useDrafts } from "../files/drafts.ts";
import { seedCheckoutFiles } from "../files/file-samples.ts";
import { seedWorkspaceStream, workspacesQuery } from "../workspaces/workspaces-query.ts";
import { loomPathType, loomSelectionType, loomTabType } from "./drops.ts";
import { layoutQueryKey } from "./layout-query.ts";

// Giving a file to the agent, and dragging from the tree: a tree file dropped
// into the layout opens there; a tab's menu, or the grip at an editor
// selection's end, opens the Workspace's chat beside the code with it as a
// context chip; and a tab or the grip drags onto a chat that is open there. What
// else a composer takes is in chats/chat-page.stories.tsx. The drags
// are native drag events with a real DataTransfer, as a browser sends them.

/** The Workspace's one chat, idle: its composer can send. */
const chat = sampleWorkspaceChats[1] as Session;

const workspace: Workspace = {
  id: sampleWorkspaceId,
  projectId: "loom",
  title: "Make Loom fit a phone",
  state: "open",
  worktree: {
    path: "D:\\loom-reimagined",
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

function resetComposers() {
  useComposerStore.setState({ words: {}, chips: {}, waiting: [], agentComposer: null });
}

const meta = preview.meta({
  tags: ["ai-generated"],
  parameters: { layout: "fullscreen" },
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

/** The Workspace's code in its default layout, with README.md open. */
const atReadme = {
  ...appAt(`/projects/loom/workspaces/${workspace.id}/code?tab=file:README.md&panel=files`),
  beforeEach: seeded((queryClient) => {
    queryClient.setQueryData(workspacesQuery.queryKey, [workspace]);
    queryClient.setQueryData(layoutQueryKey({ workspaceId: workspace.id }), null);
    queryClient.setQueryData(sessionsQuery.queryKey, [chat]);
    seedCheckoutFiles(queryClient, { workspaceId: workspace.id });
  }),
};

const slow = { timeout: 5000 };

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
 * Drags `source` onto `target` as a browser does, at a point given as a
 * fraction of the target's box; `dataTransfer` may come filled, as a drag
 * from outside the page does. Says what was carried and whether a drop zone
 * lit up before the drop.
 */
function drag(
  source: Element | null,
  target: Element,
  fx = 0.5,
  fy = 0.5,
  dataTransfer = new DataTransfer(),
) {
  source?.dispatchEvent(dragEvent("dragstart", dataTransfer));
  const box = target.getBoundingClientRect();
  const point = { x: box.left + box.width * fx, y: box.top + box.height * fy };
  target.dispatchEvent(dragEvent("dragenter", dataTransfer, point));
  target.dispatchEvent(dragEvent("dragover", dataTransfer, point));
  const lit = dropZoneShown(target as HTMLElement);
  const types = [...dataTransfer.types];
  target.dispatchEvent(dragEvent("drop", dataTransfer, point));
  source?.dispatchEvent(dragEvent("dragend", dataTransfer, point));
  return { lit, types };
}

/** The group whose active tab is `name`: dockview names a group's region after it. */
function groupOf(canvasElement: HTMLElement, name: string): Promise<HTMLElement> {
  return within(canvasElement).findByRole("region", { name }, slow);
}

function tabsIn(group: HTMLElement): string[] {
  return within(group)
    .getAllByRole("tab")
    .map((tab) => tab.getAttribute("aria-label") ?? "");
}

function contentOf(group: HTMLElement): HTMLElement {
  const content = group.querySelector<HTMLElement>(".dv-content-container");
  if (!content) throw new Error("The group has no content area");
  return content;
}

/** A row of Files' tree, inside its shadow root. */
async function treeRow(canvasElement: HTMLElement, path: string): Promise<HTMLElement> {
  return waitFor(() => {
    const host = canvasElement.querySelector("file-tree-container");
    const row = host?.shadowRoot?.querySelector<HTMLElement>(`[data-item-path="${path}"]`);
    if (!row) throw new Error(`No row for ${path} yet`);
    return row;
  }, slow);
}

/** The composer of the Workspace's chat, once it has opened beside the code. */
function composer(canvasElement: HTMLElement) {
  return within(canvasElement).findByRole("form", { name: "Send a message" }, slow);
}

/** The chips on the composer, by their labels. */
function chipsOn(form: HTMLElement): string[] {
  const list = within(form).queryByRole("list", { name: "Context" });
  return list
    ? within(list)
        .getAllByRole("listitem")
        .map((chip) => chip.textContent ?? "")
    : [];
}

async function editorReady(group: HTMLElement) {
  await waitFor(() => {
    const surface = group.querySelector('[data-code-surface="file-view"]');
    expect(surface).toHaveAttribute("aria-busy", "false");
  }, slow);
}

/**
 * A file dragged from Files onto the right edge of a group opens
 * in a new group there. The drag carries Loom's path type.
 */
export const TreeFileDroppedOnAnEdge = meta.story({
  ...atReadme,
  play: async ({ canvasElement }) => {
    const main = await groupOf(canvasElement, "README.md");
    await editorReady(main);
    const row = await treeRow(canvasElement, ".gitignore");
    const { lit, types } = drag(row, contentOf(main), 0.95, 0.5);
    await expect(types).toContain(loomPathType);
    await expect(lit).toBe(true);

    const split = await groupOf(canvasElement, ".gitignore");
    await expect(tabsIn(split)).toEqual([".gitignore"]);
    await expect(tabsIn(await groupOf(canvasElement, "README.md"))).toEqual(["README.md"]);
    await expect(split.getBoundingClientRect().left).toBeGreaterThan(
      (await groupOf(canvasElement, "README.md")).getBoundingClientRect().left,
    );
    // A dropped file is kept, not a preview.
    const tab = within(split).getByRole("tab", { name: ".gitignore" });
    await expect(within(tab).getByText(".gitignore")).not.toHaveClass("italic");
  },
});

/** A tree file dropped on a group's centre joins it, beside what is open there. */
export const TreeFileDroppedOnAGroup = meta.story({
  ...atReadme,
  play: async ({ canvasElement }) => {
    const main = await groupOf(canvasElement, "README.md");
    await editorReady(main);
    drag(await treeRow(canvasElement, ".gitignore"), contentOf(main));
    await waitFor(async () =>
      expect(tabsIn(await groupOf(canvasElement, ".gitignore"))).toEqual([
        "README.md",
        ".gitignore",
      ]),
    );
  },
});

/**
 * Lines selected in an editor show a grip at their end, which carries them
 * when dragged; pressed, it opens the chat with a chip that names the file and
 * its lines.
 */
export const SelectionAddsContext = meta.story({
  ...atReadme,
  play: async ({ canvasElement }) => {
    const main = await groupOf(canvasElement, "README.md");
    await editorReady(main);
    const monaco = peekMonaco()!;
    const editor = await waitFor(() => {
      const found = monaco.editor
        .getEditors()
        .find((candidate) => candidate.getModel()?.uri.path.endsWith("/README.md"));
      expect(found).toBeDefined();
      return found!;
    }, slow);
    editor.focus();
    editor.setSelection(new monaco.Selection(1, 1, 3, 5));
    const grip = await waitFor(() => {
      const found = main.querySelector<HTMLElement>("[data-selection-grip]");
      expect(found).not.toBeNull();
      expect(found!.hidden).toBe(false);
      return found!;
    }, slow);
    await expect(grip).toHaveAttribute("aria-label", "Add lines 1–3 to the agent context");

    const { types } = drag(grip, contentOf(main));
    await expect(types).toContain(loomSelectionType);

    await userEvent.click(grip);
    const form = await composer(canvasElement);
    await waitFor(() => expect(chipsOn(form)).toEqual(["README.md:1–3"]));
  },
});

/** "Add to agent context" in a tab's menu opens the chat beside the code with the file; Back closes it. */
export const TabMenuAddsContext = meta.story({
  ...atReadme,
  play: async ({ canvas, canvasElement }) => {
    const main = await groupOf(canvasElement, "README.md");
    const tab = within(main).getByRole("tab", { name: "README.md" });
    await userEvent.pointer({ keys: "[MouseRight]", target: within(tab).getByText("README.md") });
    const menu = await within(canvasElement.ownerDocument.body).findByRole("menu", {
      name: "README.md menu",
    });
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Add to agent context" }));
    const form = await composer(canvasElement);
    await waitFor(() => expect(chipsOn(form)).toEqual(["README.md"]));
    await expect(await groupOf(canvasElement, "README.md")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(form).not.toBeInTheDocument());
    await expect(await groupOf(canvasElement, "README.md")).toBeVisible();
  },
});

/**
 * A tab, and lines by their grip, dragged from the code onto the message box of
 * the chat beside it. The box lights up, and the layout offers no place of its own.
 */
export const DraggedOntoTheChat = meta.story({
  ...appAt(`/projects/loom/workspaces/${workspace.id}/code?tab=file:README.md&chat=${chat.id}`),
  beforeEach: atReadme.beforeEach,
  play: async ({ canvasElement }) => {
    const main = await groupOf(canvasElement, "README.md");
    await editorReady(main);
    const form = await composer(canvasElement);
    const box = within(form).getByRole("textbox", { name: "Message" });
    const tab = within(main).getByRole("tab", { name: "README.md" });
    const { lit, types } = drag(tab.closest(".dv-tab"), box);
    await expect(types).toContain(loomTabType);
    await expect(lit).toBe(false);
    await waitFor(() => expect(chipsOn(form)).toEqual(["README.md"]));

    const monaco = peekMonaco()!;
    const editor = monaco.editor
      .getEditors()
      .find((candidate) => candidate.getModel()?.uri.path.endsWith("/README.md"))!;
    editor.setSelection(new monaco.Selection(1, 1, 3, 5));
    const grip = await waitFor(() => {
      const found = main.querySelector<HTMLElement>("[data-selection-grip]:not([hidden])");
      expect(found).not.toBeNull();
      return found!;
    });
    drag(grip, box);
    await waitFor(() => expect(chipsOn(form)).toEqual(["README.md", "README.md:1–3"]));
    await expect(tabsIn(main)).toEqual(["README.md"]);
  },
});

/** Bare text dropped on a group does nothing: no drop zone, no tab. */
export const StrayTextDropDoesNothing = meta.story({
  ...atReadme,
  play: async ({ canvasElement }) => {
    const main = await groupOf(canvasElement, "README.md");
    await editorReady(main);
    const text = new DataTransfer();
    text.setData("text/plain", "src/app.ts");
    const { lit } = drag(null, contentOf(main), 0.95, 0.5, text);
    await expect(lit).toBe(false);
    await expect(tabsIn(main)).toEqual(["README.md"]);
  },
});
