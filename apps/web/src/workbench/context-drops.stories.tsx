import type { Session, Workspace } from "@loom/contract";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { sampleThreads, sampleWorkspaceId } from "../chats/chat-samples.ts";
import { useComposerStore } from "../chats/composer-store.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { peekMonaco } from "../code/monaco.ts";
import { useDrafts } from "../files/drafts.ts";
import { seedCheckoutFiles } from "../files/file-samples.ts";
import { seedWorkspaceStream, workspacesQuery } from "../workspaces/workspaces-query.ts";
import { loomPathType } from "./drops.ts";
import { openThread } from "./dock.ts";
import { useDockApi } from "./dock-api.ts";
import { layoutQueryKey } from "./layout-query.ts";

// Dragging from the tree and onto the composer: a tree file dropped into the
// layout opens there; a tab, a tree file or an editor selection dropped on a
// thread's composer becomes a context chip; a stray drop of bare text does
// nothing. The thread's tab is split beside README.md's, as "Split right" puts it. The drags are native drag events with a real DataTransfer, as a
// browser sends them.

/** The Workspace's one thread, idle: its composer can send. */
const thread = sampleThreads[1] as Session;

const workspace: Workspace = {
  id: sampleWorkspaceId,
  projectId: "loom",
  title: "Make the thread view fit a phone",
  state: "open",
  worktree: {
    path: "D:\\loom-reimagined",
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
      sessions: [thread],
    });
    return () => {
      unseed();
      useDrafts.setState({ drafts: {} });
      resetComposers();
    };
  },
});

/** The Workspace in its default layout, with README.md open. */
const atReadme = {
  ...appAt(`/projects/loom/workspaces/${workspace.id}?tab=file:README.md&panel=files`),
  beforeEach: seeded((queryClient) => {
    queryClient.setQueryData(workspacesQuery.queryKey, [workspace]);
    queryClient.setQueryData(layoutQueryKey(workspace.id), null);
    queryClient.setQueryData(sessionsQuery.queryKey, [thread]);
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

/** A row of the Files panel's tree, inside its shadow root. */
async function treeRow(canvasElement: HTMLElement, path: string): Promise<HTMLElement> {
  return waitFor(() => {
    const host = canvasElement.querySelector("file-tree-container");
    const row = host?.shadowRoot?.querySelector<HTMLElement>(`[data-item-path="${path}"]`);
    if (!row) throw new Error(`No row for ${path} yet`);
    return row;
  }, slow);
}

/** The thread's tab in a group of its own, right of README.md's, so both show. */
async function threadBeside() {
  const api = await waitFor(() => {
    const docked = useDockApi.getState().api;
    if (!docked?.getPanel("file:README.md")) throw new Error("README.md isn't open yet");
    return docked;
  }, slow);
  if (api.getPanel(`thread:${thread.id}`)) return;
  const tab = openThread(api, thread.id);
  tab.api.moveTo({ group: tab.group, position: "right" });
}

/** The thread's composer and its message box, once the thread shows beside README.md. */
async function composer(canvasElement: HTMLElement) {
  await threadBeside();
  const form = await within(canvasElement).findByRole("form", { name: "Send a message" }, slow);
  return { form, message: within(form).getByRole("textbox", { name: "Message" }) };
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
 * A file dragged from the Files panel onto the right edge of a group opens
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
 * An editor tab dropped on the Agent panel's composer becomes a chip; the tab
 * stays where it was, and no drop zone shows over the composer. The chip can
 * be removed before sending.
 */
export const TabDroppedOnTheComposer = meta.story({
  ...atReadme,
  play: async ({ canvasElement }) => {
    const main = await groupOf(canvasElement, "README.md");
    await editorReady(main);
    const { form, message } = await composer(canvasElement);
    const { lit } = drag(within(main).getByRole("tab", { name: "README.md" }), message);
    await expect(lit).toBe(false);
    await waitFor(() => expect(chipsOn(form)).toEqual(["README.md"]));
    await expect(tabsIn(main)).toEqual(["README.md"]);
    // The chip goes into the message as a mention, so Send is ready without words.
    await expect(within(form).getByRole("button", { name: "Send" })).toBeEnabled();

    await userEvent.click(within(form).getByRole("button", { name: "Remove README.md" }));
    await expect(chipsOn(form)).toEqual([]);
    await expect(within(form).getByRole("button", { name: "Send" })).toBeDisabled();
  },
});

/** A tree file dropped on the composer becomes a chip too; an image shows as one. */
export const TreeFilesDroppedOnTheComposer = meta.story({
  ...atReadme,
  play: async ({ canvasElement }) => {
    const { form, message } = await composer(canvasElement);
    drag(await treeRow(canvasElement, ".gitignore"), message);
    drag(await treeRow(canvasElement, "logo.png"), message);
    // Dropped twice, a file is one chip.
    drag(await treeRow(canvasElement, ".gitignore"), message);
    await waitFor(() => expect(chipsOn(form)).toEqual([".gitignore", "logo.png"]));
  },
});

/**
 * Bare text dropped on the composer or on a group does nothing: no chip, no
 * pasted words, no drop zone, no tab.
 */
export const StrayTextDropDoesNothing = meta.story({
  ...atReadme,
  play: async ({ canvasElement }) => {
    const main = await groupOf(canvasElement, "README.md");
    await editorReady(main);
    const { form, message } = await composer(canvasElement);

    const text = new DataTransfer();
    text.setData("text/plain", "src/app.ts");
    drag(null, message, 0.5, 0.5, text);
    const onGroup = new DataTransfer();
    onGroup.setData("text/plain", "src/app.ts");
    const { lit } = drag(null, contentOf(main), 0.95, 0.5, onGroup);

    await expect(lit).toBe(false);
    await expect(chipsOn(form)).toEqual([]);
    await expect(message).toHaveValue("");
    await expect(form).not.toHaveAttribute("data-dropping");
    await expect(tabsIn(main)).toEqual(["README.md"]);
  },
});

/**
 * Lines selected in an editor show a grip at their end; dragged onto the
 * composer, they become a chip naming the file and its lines.
 */
export const SelectionDroppedOnTheComposer = meta.story({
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

    const { form, message } = await composer(canvasElement);
    drag(grip, message);
    await waitFor(() => expect(chipsOn(form)).toEqual(["README.md:1–3"]));
  },
});

/** "Add to agent context" in a tab's menu does what dropping the tab does, on the open thread. */
export const TabMenuAddsContext = meta.story({
  ...atReadme,
  play: async ({ canvasElement }) => {
    await threadBeside();
    const main = await groupOf(canvasElement, "README.md");
    const tab = within(main).getByRole("tab", { name: "README.md" });
    await userEvent.pointer({ keys: "[MouseRight]", target: within(tab).getByText("README.md") });
    const menu = await within(canvasElement.ownerDocument.body).findByRole("menu", {
      name: "README.md menu",
    });
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Add to agent context" }));
    const { form } = await composer(canvasElement);
    await waitFor(() => expect(chipsOn(form)).toEqual(["README.md"]));
  },
});

/** With no thread open, "Add to agent context" opens a new thread's tab, whose composer takes it. */
export const TabMenuStartsAThread = meta.story({
  ...atReadme,
  play: async ({ canvasElement }) => {
    const main = await groupOf(canvasElement, "README.md");
    const tab = within(main).getByRole("tab", { name: "README.md" });
    await userEvent.pointer({ keys: "[MouseRight]", target: within(tab).getByText("README.md") });
    const menu = await within(canvasElement.ownerDocument.body).findByRole("menu", {
      name: "README.md menu",
    });
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Add to agent context" }));
    await expect(
      await within(canvasElement).findByRole("tab", { name: "New thread" }, slow),
    ).toHaveAttribute("aria-selected", "true");
    const form = await within(canvasElement).findByRole("form", { name: "Start a thread" }, slow);
    await waitFor(() => expect(chipsOn(form)).toEqual(["README.md"]));
  },
});
