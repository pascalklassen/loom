import type { Session, WorkbenchLayout, Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { settled } from "../../.storybook/settled.ts";
import { sampleSessions } from "../chats/chat-samples.ts";
import { draftKey, useDrafts } from "../files/drafts.ts";
import { monacoReady, peekMonaco } from "../code/monaco.ts";
import { applyFileChanges } from "../files/file-events.ts";
import { sampleFilePaths, seedCheckoutFiles } from "../files/file-samples.ts";
import { conflictedStatus, seedGit } from "../git/git-samples.ts";
import { seedWorkspaceStream, workspacesQuery } from "../workspaces/workspaces-query.ts";
import { layoutQueryKey } from "./layout-query.ts";
import { panelId, panelTitle, type CodeParams } from "./panel-kinds.ts";

// File tabs in the whole workbench, at an address (`appAt`): preview, kept and
// pinned tabs, the tab menu, deep links and tabs that don't fit; drafts, the
// "Changed on disk" bar, the close prompt and a main checkout's read-only
// files.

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

const meta = preview.meta({
  tags: ["ai-generated"],
  parameters: { layout: "fullscreen" },
  // A file tab first suspends while Monaco loads, in the play function's click otherwise.
  loaders: [async () => void (await monacoReady())],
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

const slow = { timeout: 5000 };

/** Files' tree, inside its shadow root, once it has drawn its rows. */
async function filesTree(canvasElement: HTMLElement) {
  const host = await waitFor(() => {
    const found = canvasElement.querySelector("file-tree-container");
    if (!found?.shadowRoot?.querySelector('[role="treeitem"]')) throw new Error("No rows yet");
    return found;
  }, slow);
  return within(host.shadowRoot as unknown as HTMLElement);
}

/** The face of the tab named `name`: what the person clicks, and where its title is. */
async function tabFace(canvasElement: HTMLElement, name: string) {
  const tab = await within(canvasElement).findByRole("tab", { name }, slow);
  return within(tab).getByText(name);
}

/** Whether the tab's title is drawn in italic, as a preview tab's is. */
async function italic(canvasElement: HTMLElement, name: string): Promise<boolean> {
  return getComputedStyle(await tabFace(canvasElement, name)).fontStyle === "italic";
}

/** The names of the file tabs, in their order in the strip. */
function fileTabs(canvasElement: HTMLElement): string[] {
  const files = new Set(sampleFilePaths.map((path) => path.slice(path.lastIndexOf("/") + 1)));
  return within(canvasElement)
    .getAllByRole("tab")
    .map((tab) => tab.getAttribute("aria-label") ?? "")
    .filter((name) => files.has(name));
}

/** Opens the tab menu of `name` with a right-click, and picks `item`. */
async function fromTabMenu(canvasElement: HTMLElement, name: string, item: string) {
  await userEvent.pointer({ keys: "[MouseRight]", target: await tabFace(canvasElement, name) });
  const menu = await within(canvasElement.ownerDocument.body).findByRole("menu");
  await userEvent.click(within(menu).getByRole("menuitem", { name: item }));
}

/** A single click previews a file in an italic tab; the next preview takes its place. */
export const PreviewTabs = meta.story({
  ...appAt("/projects/loom/code?panel=files"),
  play: async ({ canvasElement }) => {
    const tree = await filesTree(canvasElement);
    await userEvent.click(tree.getByRole("treeitem", { name: "README.md" }));
    await expect(await italic(canvasElement, "README.md")).toBe(true);
    await userEvent.click(tree.getByRole("treeitem", { name: "package.json" }));
    await expect(await italic(canvasElement, "package.json")).toBe(true);
    await waitFor(() => expect(fileTabs(canvasElement)).toEqual(["package.json"]));
  },
});

/** The first file opened in a Code with nothing open takes its address: Back leaves Code. */
export const TheFirstFile = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas, canvasElement }) => {
    const rows = within(await canvas.findByRole("list", { name: "In loom-reimagined" }));
    await userEvent.click(rows.getByRole("link", { name: "Code" }));
    const readme = await canvas.findByRole("tab", { name: "README.md" }, slow);
    await userEvent.click(within(readme).getByTitle("Close"));
    await waitFor(() => expect(canvas.queryByRole("tab")).toBeNull());
    const tree = await filesTree(canvasElement);
    await userEvent.click(tree.getByRole("treeitem", { name: "package.json" }));
    await expect(await canvas.findByText("Read only", undefined, slow)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await expect(
      await canvas.findByRole("heading", { name: "loom-reimagined", level: 1 }),
    ).toBeVisible();
  },
});

/** Double-clicking a preview tab keeps it: the next preview opens beside it. */
export const KeepingATab = meta.story({
  ...appAt("/projects/loom/code?panel=files"),
  play: async ({ canvasElement }) => {
    const tree = await filesTree(canvasElement);
    await userEvent.click(tree.getByRole("treeitem", { name: "README.md" }));
    await userEvent.dblClick(await tabFace(canvasElement, "README.md"));
    await waitFor(async () => expect(await italic(canvasElement, "README.md")).toBe(false));
    await userEvent.click(tree.getByRole("treeitem", { name: "package.json" }));
    await waitFor(() => expect(fileTabs(canvasElement)).toEqual(["README.md", "package.json"]));
    await expect(await italic(canvasElement, "package.json")).toBe(true);
  },
});

/** Pinning from the tab menu moves the tab to the front; the menu then offers to unpin it. */
export const PinningATab = meta.story({
  ...appAt("/projects/loom/code?tab=file:README.md&panel=files"),
  play: async ({ canvasElement }) => {
    const tree = await filesTree(canvasElement);
    await userEvent.dblClick(tree.getByRole("treeitem", { name: "package.json" }));
    await waitFor(() => expect(fileTabs(canvasElement)).toEqual(["README.md", "package.json"]));
    await fromTabMenu(canvasElement, "package.json", "Pin tab");
    await waitFor(() => expect(fileTabs(canvasElement)).toEqual(["package.json", "README.md"]));
    await userEvent.pointer({
      keys: "[MouseRight]",
      target: await tabFace(canvasElement, "package.json"),
    });
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByRole("menuitem", { name: "Unpin tab" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
  },
});

/** The tab menu closes the tabs to the right, or every other tab but the pinned ones. */
export const ClosingFromTheTabMenu = meta.story({
  ...appAt("/projects/loom/code?tab=file:README.md&panel=files"),
  play: async ({ canvasElement }) => {
    const tree = await filesTree(canvasElement);
    await userEvent.dblClick(tree.getByRole("treeitem", { name: "package.json" }));
    await userEvent.dblClick(tree.getByRole("treeitem", { name: ".gitignore" }));
    await waitFor(() =>
      expect(fileTabs(canvasElement)).toEqual(["README.md", "package.json", ".gitignore"]),
    );
    await fromTabMenu(canvasElement, "README.md", "Close to the right");
    await waitFor(() => expect(fileTabs(canvasElement)).toEqual(["README.md"]));

    await userEvent.dblClick(tree.getByRole("treeitem", { name: "package.json" }));
    await userEvent.dblClick(tree.getByRole("treeitem", { name: ".gitignore" }));
    await fromTabMenu(canvasElement, "README.md", "Pin tab");
    await fromTabMenu(canvasElement, ".gitignore", "Close others");
    await waitFor(() => expect(fileTabs(canvasElement)).toEqual(["README.md", ".gitignore"]));
  },
});

/** A link naming a file that isn't in the layout opens it, read-only. */
export const ADeepLinkToAFile = meta.story({
  ...appAt("/projects/loom/code?tab=file:src/count-lines.ts&panel=files"),
  play: async ({ canvas, canvasElement }) => {
    await expect(
      await canvas.findByRole("tab", { name: "count-lines.ts", selected: true }, slow),
    ).toBeVisible();
    await expect(await italic(canvasElement, "count-lines.ts")).toBe(false);
    await waitFor(() => {
      const editor = canvasElement.querySelector('[data-code-surface="file-view"]');
      expect(editor).toHaveAttribute("aria-busy", "false");
    }, slow);
  },
});

/** A binary file's tab says why it shows nothing. */
export const ABinaryFile = meta.story({
  ...appAt("/projects/loom/code?tab=file:logo.png&panel=files"),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText(/logo.png is a binary file/, undefined, slow),
    ).toBeVisible();
  },
});

/** A Workspace whose stored layout has more tabs than its group can show. */
function crowdedLayout(): WorkbenchLayout {
  const tabs: CodeParams[] = sampleFilePaths.map((path) => ({ kind: "file", path }));
  const panels: WorkbenchLayout["dockview"]["panels"] = {};
  for (const params of tabs) {
    const id = panelId(params);
    panels[id] = { id, contentComponent: params.kind, title: panelTitle(params), params };
  }
  return {
    dockview: {
      grid: {
        root: {
          type: "branch",
          size: 700,
          data: [
            {
              type: "leaf",
              size: 800,
              data: {
                id: "main",
                views: tabs.map(panelId),
                activeView: panelId(tabs[0]!),
              },
            },
          ],
        },
        width: 1200,
        height: 700,
        orientation: "HORIZONTAL",
      },
      panels,
      activeGroup: "main",
    },
  };
}

const withCrowdedWorkspace = seeded((queryClient) => {
  queryClient.setQueryData(workspacesQuery.queryKey, [busy]);
  queryClient.setQueryData(layoutQueryKey({ workspaceId: busy.id }), crowdedLayout());
  seedCheckoutFiles(queryClient, { workspaceId: busy.id });
});

/** Tabs that don't fit go into the group's overflow list, which still reaches each of them. */
export const TabsThatDontFit = meta.story({
  ...appAt(`/projects/loom/workspaces/${busy.id}/code?panel=files`),
  beforeEach: withCrowdedWorkspace,
  play: async ({ canvasElement }) => {
    await within(canvasElement).findByRole("tab", { name: ".gitignore" }, slow);
    const overflow = await waitFor(() => {
      const found = canvasElement.querySelector<HTMLElement>(".dv-tabs-overflow-dropdown-root");
      if (!found) throw new Error("No overflow list yet");
      return found;
    }, slow);
    // The button takes room from the tabs, and one more goes into the list, which
    // keeps what it held when it opened.
    await settled();
    // The list opens at the pointer.
    const { left, bottom } = overflow.getBoundingClientRect();
    await userEvent.pointer({
      keys: "[MouseLeft]",
      target: overflow,
      coords: { clientX: left, clientY: bottom },
    });
    const list = await waitFor(() => {
      const found = canvasElement.ownerDocument.querySelector(".dv-tabs-overflow-container");
      expect(found).toBeVisible();
      return found!;
    });
    await expect(list.querySelectorAll(".dv-tab")).toHaveLength(Number(overflow.textContent));
  },
});

/** The Workspace with no stored layout and the sample files, some of them already deleted on disk. */
function withWorkspaceFiles(deleted: string[]) {
  return seeded((queryClient) => {
    queryClient.setQueryData(workspacesQuery.queryKey, [busy]);
    queryClient.setQueryData(layoutQueryKey({ workspaceId: busy.id }), null);
    seedCheckoutFiles(queryClient, { workspaceId: busy.id });
    const changes = deleted.map((path) => ({ kind: "deleted" as const, path }));
    if (changes.length > 0) applyFileChanges(queryClient, { workspaceId: busy.id }, changes);
  });
}

/** A tab whose file isn't on disk stays open and says so, with a way to close it. */
export const ADeletedFile = meta.story({
  ...appAt(`/projects/loom/workspaces/${busy.id}/code?tab=file:src/app.ts&panel=files`),
  beforeEach: withWorkspaceFiles(["src/app.ts"]),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/was deleted/, undefined, slow)).toHaveTextContent(
      "src/app.ts was deleted. If it comes back, it shows here again.",
    );
    await expect(canvas.getByRole("tab", { name: "app.ts", selected: true })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Close the tab" })).toBeVisible();
  },
});

/**
 * The Worktree's watcher reports the open file deleted: the tab stays and says
 * so, the tree drops the file, and Close the tab closes it.
 */
export const DeletedWhileOpen = meta.story({
  ...appAt(`/projects/loom/workspaces/${busy.id}/code?tab=file:src/app.ts&panel=files`),
  beforeEach: withWorkspaceFiles([]),
  play: async ({ canvas, canvasElement, loaded }) => {
    await waitFor(() => {
      const editor = canvasElement.querySelector('[data-code-surface="file-view"]');
      expect(editor).toHaveAttribute("aria-busy", "false");
    }, slow);
    const tree = await filesTree(canvasElement);
    await userEvent.click(tree.getByRole("treeitem", { name: "src" }));
    await expect(await tree.findByRole("treeitem", { name: "app.ts" })).toBeVisible();

    // What the Workspace's stream delivers when the agent deletes the file.
    applyFileChanges(loaded.queryClient as QueryClient, { workspaceId: busy.id }, [
      { kind: "deleted", path: "src/app.ts" },
    ]);
    // The path is its own element inside the sentence: find the sentence, then read it whole.
    await expect(await canvas.findByText(/was deleted/, undefined, slow)).toHaveTextContent(
      "src/app.ts was deleted.",
    );
    await expect(canvas.getByRole("tab", { name: "app.ts" })).toBeVisible();
    await waitFor(() => expect(tree.queryByRole("treeitem", { name: "app.ts" })).toBeNull());
    await userEvent.click(canvas.getByRole("button", { name: "Close the tab" }));
    await waitFor(() => expect(canvas.queryByRole("tab", { name: "app.ts" })).toBeNull());
  },
});

/** The hash the sample files read with (`file-samples.ts`): what a draft starts from. */
const sampleHash = "0".repeat(64);
const draftText = 'export const app = "loom, edited";\n';

/** The Workspace with its sample files and a draft of src/app.ts that started from `base`. */
function withDraftOfApp(base: string) {
  return seeded((queryClient) => {
    queryClient.setQueryData(workspacesQuery.queryKey, [busy]);
    queryClient.setQueryData(layoutQueryKey({ workspaceId: busy.id }), null);
    seedCheckoutFiles(queryClient, { workspaceId: busy.id });
    useDrafts.getState().edit(draftKey(busy.id, "src/app.ts"), draftText, base);
  });
}

/**
 * The editor's text as Monaco draws it (its lines, without the hidden input),
 * once it has mounted and, given `containing`, once it shows that: Monaco
 * draws its lines a moment after it mounts.
 */
async function editorText(
  canvasElement: HTMLElement,
  containing?: string,
  surface = "file-view",
): Promise<string> {
  return waitFor(() => {
    const editor = canvasElement.querySelector(`[data-code-surface="${surface}"]`);
    expect(editor).toHaveAttribute("aria-busy", "false");
    const lines = [...(editor?.querySelectorAll(".view-lines") ?? [])];
    // Monaco draws spaces as no-break spaces.
    const text = lines
      .map((line) => line.textContent ?? "")
      .join("\n")
      .replaceAll("\u00a0", " ");
    if (containing !== undefined) expect(text).toContain(containing);
    return text;
  }, slow);
}

/** The Monaco editor of the model whose path ends with `suffix`, once there is one. */
function editorOf(suffix: string) {
  return waitFor(() => {
    const editor = peekMonaco()
      ?.editor.getEditors()
      .find((candidate) => candidate.getModel()?.uri.path.endsWith(suffix));
    expect(editor).toBeDefined();
    return editor!;
  }, slow);
}

/**
 * A file with a draft: its tab and its row under Files have a dot, the editor
 * shows the draft, and the top bar has Save.
 */
export const ADraft = meta.story({
  ...appAt(`/projects/loom/workspaces/${busy.id}/code?tab=file:src/app.ts&panel=files`),
  beforeEach: withDraftOfApp(sampleHash),
  play: async ({ canvas, canvasElement }) => {
    const tab = await canvas.findByRole("tab", { name: "app.ts", selected: true }, slow);
    await expect(tab).toHaveAccessibleDescription("Unsaved changes");
    await expect(tab.querySelector("[data-draft-dot]")!.getBoundingClientRect().width).toBe(8);
    await editorText(canvasElement, "loom, edited");
    await expect(canvas.queryByRole("group", { name: "Changed on disk" })).toBeNull();
    await expect(canvas.getByRole("button", { name: "Save" })).toBeVisible();
    const tree = await filesTree(canvasElement);
    await userEvent.click(tree.getByRole("treeitem", { name: "src" }));
    const row = await tree.findByRole("treeitem", { name: "app.ts" });
    await expect(row.querySelector('[title="Unsaved changes"]')).not.toBeNull();
  },
});

/** Typing into a preview tab's file starts a draft and keeps the tab open. */
export const EditingAPreview = meta.story({
  ...appAt(`/projects/loom/workspaces/${busy.id}/code?panel=files`),
  beforeEach: withWorkspaceFiles([]),
  play: async ({ canvas, canvasElement }) => {
    const tree = await filesTree(canvasElement);
    await userEvent.click(tree.getByRole("treeitem", { name: ".gitignore" }));
    await expect(await italic(canvasElement, ".gitignore")).toBe(true);
    await editorText(canvasElement);
    await expect(
      canvasElement.querySelector('[data-code-surface="file-view"][data-editable]'),
    ).not.toBeNull();
    // Typed as Monaco types a key: its own "type" command on the focused editor.
    const editor = await editorOf("/.gitignore");
    editor.focus();
    editor.trigger("keyboard", "type", { text: "Edited. " });

    const tab = canvas.getByRole("tab", { name: ".gitignore" });
    await waitFor(() => expect(tab).toHaveAccessibleDescription("Unsaved changes"));
    await expect(await italic(canvasElement, ".gitignore")).toBe(false);
    await expect(useDrafts.getState().drafts[draftKey(busy.id, ".gitignore")]?.base).toBe(
      sampleHash,
    );
  },
});

/**
 * Typed here in the moment before this window heard of a draft from another
 * one: the other's text stays, and a toast says so.
 */
export const EditedInAnotherWindow = meta.story({
  ...appAt(`/projects/loom/workspaces/${busy.id}/code?tab=file:src/app.ts&panel=files`),
  beforeEach: withDraftOfApp(sampleHash),
  play: async ({ canvas, canvasElement }) => {
    await editorText(canvasElement, "loom, edited");
    const theirs = 'export const app = "loom, from the other window";\n';
    // The other window's write, as this one finds it before the browser tells it.
    localStorage.setItem(
      "loom.drafts",
      localStorage
        .getItem("loom.drafts")!
        .replace(JSON.stringify(draftText), JSON.stringify(theirs)),
    );
    const editor = await editorOf("/src/app.ts");
    editor.focus();
    editor.trigger("keyboard", "type", { text: "x" });
    await expect(
      await canvas.findByText("src/app.ts was edited in another window"),
    ).toBeInTheDocument();
    await editorText(canvasElement, "from the other window");
    await expect(useDrafts.getState().drafts[draftKey(busy.id, "src/app.ts")]?.content).toBe(
      theirs,
    );
  },
});

/** The file changed on disk under the draft: the bar offers Keep mine, Take theirs and Compare. */
export const ChangedOnDisk = meta.story({
  ...appAt(`/projects/loom/workspaces/${busy.id}/code?tab=file:src/app.ts&panel=files`),
  // The draft started from another file than the one on disk now.
  beforeEach: withDraftOfApp("f".repeat(64)),
  play: async ({ canvas, canvasElement }) => {
    const bar = await canvas.findByRole("group", { name: "Changed on disk" }, slow);
    for (const name of ["Keep mine", "Take theirs", "Compare"]) {
      await expect(within(bar).getByRole("button", { name })).toBeEnabled();
    }
    await editorText(canvasElement, "loom, edited");
  },
});

/**
 * Compare opens a draft tab, the file on disk beside the draft. Take theirs
 * drops the draft: the file's tab shows the file on disk again, with the
 * keyboard in its editor.
 */
export const ComparingThenTakingTheirs = meta.story({
  ...appAt(`/projects/loom/workspaces/${busy.id}/code?tab=file:src/app.ts&panel=files`),
  beforeEach: withDraftOfApp("f".repeat(64)),
  play: async ({ canvas, canvasElement }) => {
    const bar = await canvas.findByRole("group", { name: "Changed on disk" }, slow);
    await expect(bar).toHaveTextContent("The file changed since you started editing it.");
    await expect(within(bar).getByRole("button", { name: "Keep mine" })).toBeEnabled();

    await userEvent.click(within(bar).getByRole("button", { name: "Compare" }));
    await expect(
      await canvas.findByRole("tab", { name: "app.ts · Draft vs disk", selected: true }, slow),
    ).toBeVisible();
    await editorText(canvasElement, "loom, edited", "review-diff");
    // The diff is computed (its changed lines are marked) before the tab goes out of view.
    await waitFor(
      () =>
        expect(
          canvasElement.querySelector('[data-code-surface="review-diff"] .line-insert'),
        ).not.toBeNull(),
      slow,
    );

    // The draft tab offers the same choice, without Compare.
    const compared = await canvas.findByRole("group", { name: "Changed on disk" }, slow);
    await expect(within(compared).getByRole("button", { name: "Take theirs" })).toBeEnabled();
    await expect(within(compared).queryByRole("button", { name: "Compare" })).toBeNull();

    await userEvent.click(canvas.getByRole("tab", { name: "app.ts" }));
    // The draft tab's bar goes out of view first: the file's own is the one meant.
    await waitFor(() => expect(compared).not.toBeVisible(), slow);
    const own = await canvas.findByRole("group", { name: "Changed on disk" }, slow);
    await userEvent.click(within(own).getByRole("button", { name: "Take theirs" }));
    await waitFor(() =>
      expect(canvas.queryByRole("group", { name: "Changed on disk" })).toBeNull(),
    );
    await editorText(canvasElement, 'export const app = "loom";');
    await waitFor(() =>
      expect(canvasElement.querySelector('[data-code-surface="file-view"]')).toContainElement(
        document.activeElement as HTMLElement,
      ),
    );
    await expect(canvas.getByRole("tab", { name: "app.ts" })).not.toHaveAccessibleDescription(
      "Unsaved changes",
    );
  },
});

/** A file of a Project's own code is read-only: the top bar says so, and nothing types into it. */
export const ReadOnly = meta.story({
  ...appAt("/projects/loom/code?tab=file:README.md&panel=files"),
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByText("Read only", undefined, slow)).toBeVisible();
    await editorText(canvasElement);
    await expect(
      canvasElement.querySelector('[data-code-surface="file-view"][data-editable]'),
    ).toBeNull();
  },
});

/** The question on closing a Draft, as it stands. */
export const TheQuestionOnClosing = meta.story({
  ...appAt(`/projects/loom/workspaces/${busy.id}/code?tab=file:src/app.ts&panel=files`),
  beforeEach: withDraftOfApp(sampleHash),
  play: async ({ canvas, canvasElement }) => {
    const tab = await canvas.findByRole("tab", { name: "app.ts" }, slow);
    await editorText(canvasElement, "loom, edited");
    await userEvent.pointer({ keys: "[MouseMiddle]", target: within(tab).getByText("app.ts") });
    await expect(
      await within(canvasElement.ownerDocument.body).findByRole("dialog", {
        name: "Save your changes to app.ts?",
      }),
    ).toBeVisible();
  },
});

/**
 * Closing a tab with a draft asks Save, Don't save or Cancel, with Cancel
 * focused. Cancel keeps the tab; Don't save closes it and drops the draft.
 */
export const ClosingADraft = meta.story({
  ...appAt(`/projects/loom/workspaces/${busy.id}/code?tab=file:src/app.ts&panel=files`),
  beforeEach: withDraftOfApp(sampleHash),
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const tab = await canvas.findByRole("tab", { name: "app.ts" }, slow);
    await userEvent.click(within(tab).getByTitle("Close"));
    const prompt = await body.findByRole("dialog", { name: "Save your changes to app.ts?" });
    await expect(within(prompt).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await expect(within(prompt).getByRole("button", { name: "Save" })).toBeVisible();
    await userEvent.click(within(prompt).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
    await expect(canvas.getByRole("tab", { name: "app.ts" })).toBeVisible();

    await userEvent.click(within(canvas.getByRole("tab", { name: "app.ts" })).getByTitle("Close"));
    const again = await body.findByRole("dialog", { name: "Save your changes to app.ts?" });
    await userEvent.click(within(again).getByRole("button", { name: "Don't save" }));
    await waitFor(() => expect(canvas.queryByRole("tab", { name: "app.ts" })).toBeNull());
    await expect(useDrafts.getState().drafts[draftKey(busy.id, "src/app.ts")]).toBeUndefined();
  },
});

/** What CSS draws after an element: the tree draws its status letters so. */
const drawnAfter = (element: Element | null) =>
  element ? getComputedStyle(element, "::after").content : null;

/**
 * Git status on tabs and in the tree: a modified file's tab carries M and says
 * "Modified"; the tree marks modified files M and a conflicted one !.
 */
export const GitStatusOnTabsAndTree = meta.story({
  ...appAt(`/projects/loom/workspaces/${busy.id}/code?tab=file:README.md&panel=files`),
  beforeEach: seeded((queryClient) => {
    queryClient.setQueryData(workspacesQuery.queryKey, [busy]);
    queryClient.setQueryData(layoutQueryKey({ workspaceId: busy.id }), null);
    seedCheckoutFiles(queryClient, { workspaceId: busy.id });
    seedGit(queryClient, busy.id, conflictedStatus);
  }),
  play: async ({ canvas, canvasElement }) => {
    const tab = await canvas.findByRole("tab", { name: "README.md", selected: true }, slow);
    await waitFor(() => expect(tab).toHaveAttribute("aria-description", "Modified"));
    await expect(drawnAfter(tab.querySelector("[data-letter]"))).toBe('"M"');

    const tree = await filesTree(canvasElement);
    await userEvent.click(tree.getByRole("treeitem", { name: "src" }));
    const readme = tree.getByRole("treeitem", { name: "README.md" });
    await waitFor(() =>
      expect(drawnAfter(readme.querySelector('[data-item-section="git"] > span'))).toBe('"M"'),
    );
    const app = await tree.findByRole("treeitem", { name: "app.ts" });
    await waitFor(() =>
      expect(drawnAfter(app.querySelector('[data-item-section="decoration"] > span'))).toBe('"!"'),
    );
  },
});
