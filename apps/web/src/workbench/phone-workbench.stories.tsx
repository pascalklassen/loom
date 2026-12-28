import type { Session, Workspace } from "@loom/contract";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { sampleSessions, sampleWorkspaceChats, sampleWorkspaceId } from "../chats/chat-samples.ts";
import { useComposerStore } from "../chats/composer-store.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { monacoReady, peekMonaco } from "../code/monaco.ts";
import { draftKey, useDrafts } from "../files/drafts.ts";
import { foundLoom, longFile, seedCheckoutFiles, seedFound } from "../files/file-samples.ts";
import { mixedStatus, seedGit } from "../git/git-samples.ts";
import { seedWorkspaceStream, workspacesQuery } from "../workspaces/workspaces-query.ts";
import { layoutQueryKey } from "./layout-query.ts";

// Code on a phone (docs/STYLEGUIDE.md, Small screens): Files or Changes as a
// list, then one file or one diff, and back. Every story checks that the place
// fits the phone's width.

/** The Workspace's one chat, idle: its composer takes context. */
const chat = sampleWorkspaceChats[1] as Session;

const workspace: Workspace = {
  id: sampleWorkspaceId,
  projectId: "loom",
  title: "Make Loom fit a phone",
  state: "open",
  worktree: {
    path: "D:\\loom-worktrees\\loom\\make-loom-fit-a-phone",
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

const resetComposers = () =>
  useComposerStore.setState({ words: {}, chips: {}, waiting: [], agentComposer: null });

const meta = preview.meta({
  tags: ["ai-generated"],
  parameters: { layout: "fullscreen" },
  globals: { viewport: { value: "phone" } },
  // A file first suspends while Monaco loads, in the play function's tap otherwise.
  loaders: [async () => void (await monacoReady())],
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

/** The Workspace, its chat and its files, from the cache. */
const withWorkspace = seeded((queryClient) => {
  queryClient.setQueryData(workspacesQuery.queryKey, [workspace]);
  queryClient.setQueryData(layoutQueryKey({ workspaceId: workspace.id }), null);
  queryClient.setQueryData(sessionsQuery.queryKey, [chat, ...sampleSessions]);
  seedCheckoutFiles(queryClient, { workspaceId: workspace.id });
});

const at = (search = "") => appAt(`/projects/loom/workspaces/${workspace.id}/code${search}`);

const slow = { timeout: 5000 };

/** Waits until the list shows, at `name`: Files or Changes. */
async function listing(canvasElement: HTMLElement, name: RegExp) {
  await waitFor(
    () =>
      expect(
        within(within(canvasElement).getByRole("group", { name: "Show" })).getByRole("button", {
          name,
        }),
      ).toHaveAttribute("aria-pressed", "true"),
    slow,
  );
}

/** Waits until the file or diff `name` has the page: the top bar names it, and no list shows. */
async function reading(canvasElement: HTMLElement, name: string) {
  const page = within(canvasElement);
  const crumbs = await page.findByRole("navigation", { name: "Breadcrumb" }, slow);
  await waitFor(() => expect(within(crumbs).getByText(name)).toBeVisible(), slow);
  await expect(page.queryByRole("group", { name: "Show" })).toBeNull();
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

/** Code opens on its files: tapping one shows it, and Back returns to the list. */
export const TheFiles = meta.story({
  ...at(),
  beforeEach: withWorkspace,
  play: async ({ canvas, canvasElement }) => {
    await listing(canvasElement, /^Files/);
    // Nothing of the wide workbench is here.
    await expect(canvas.queryByRole("button", { name: /right sidebar/ })).toBeNull();
    await expect(canvas.queryByRole("tab")).toBeNull();
    const tree = await treeIn(canvasElement);
    await fits(canvasElement);

    await userEvent.click(tree.getByRole("treeitem", { name: "README.md" }));
    await reading(canvasElement, "README.md");
    await expect(canvasElement.querySelector("file-tree-container")).toBeNull();
    await fits(canvasElement);

    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await listing(canvasElement, /^Files/);
  },
});

const withChanges = seeded((queryClient) => {
  queryClient.setQueryData(workspacesQuery.queryKey, [workspace]);
  queryClient.setQueryData(layoutQueryKey({ workspaceId: workspace.id }), null);
  queryClient.setQueryData(sessionsQuery.queryKey, [chat, ...sampleSessions]);
  seedCheckoutFiles(queryClient, { workspaceId: workspace.id });
  seedGit(queryClient, workspace.id, mixedStatus);
});

/** Changes, from the address: the same list a wide screen has beside the code. */
export const TheChanges = meta.story({
  ...at("?panel=changes"),
  beforeEach: withChanges,
  play: async ({ canvas, canvasElement }) => {
    await listing(canvasElement, /^Changes/);
    await expect(
      await canvas.findByRole("button", { name: /^README\.md modified/ }, slow),
    ).toBeVisible();
    await fits(canvasElement);
  },
});

/** Search, the third list: a result opens its file at the line, and Back returns to the results. */
export const TheSearch = meta.story({
  ...at("?panel=search"),
  beforeEach: seeded((queryClient) => {
    withWorkspace({ loaded: { queryClient } });
    seedFound(queryClient, { workspaceId: workspace.id }, "loom", foundLoom);
  }),
  play: async ({ canvas, canvasElement }) => {
    await listing(canvasElement, /^Search/);
    await userEvent.type(canvas.getByRole("textbox", { name: "Search in Code" }), "loom");
    await userEvent.click(await canvas.findByRole("button", { name: /^Line 150/ }, slow));
    await reading(canvasElement, "steps.ts");
    await waitFor(() => {
      const editor = peekMonaco()
        ?.editor.getEditors()
        .find((each) => each.getModel()?.uri.path.endsWith(longFile));
      const [seen] = editor?.getVisibleRanges() ?? [];
      expect(seen?.startLineNumber).toBeGreaterThan(100);
      expect(seen?.endLineNumber).toBeGreaterThanOrEqual(150);
    }, slow);
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await listing(canvasElement, /^Search/);
    await expect(await canvas.findByText("3 lines in 3 files")).toBeVisible();
    await fits(canvasElement);
  },
});

/**
 * One diff, from its row: in one column with its lines wrapped, each hunk's
 * lines named in words beside its button. Back returns to Changes.
 */
export const ADiff = meta.story({
  ...at("?panel=changes"),
  beforeEach: withChanges,
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(
      await canvas.findByRole("button", { name: /^README\.md modified/ }, slow),
    );
    await reading(canvasElement, "README.md · Diff");
    // Once Monaco has drawn both sides and named them.
    await waitFor(() => {
      const sides = canvasElement.querySelectorAll(".native-edit-context");
      expect(sides).toHaveLength(2);
      for (const side of sides) expect(side.getAttribute("aria-label")).not.toBe("");
    }, slow);
    // The hunk's bar comes once Monaco has computed the diff, after both sides.
    await canvas.findByRole("button", { name: /^Stage hunk/ }, slow);
    await expect(canvas.queryByRole("button", { name: "Side by side" })).toBeNull();
    await expect(canvas.queryByText(/^@@/)).toBeNull();
    await fits(canvasElement);

    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await listing(canvasElement, /^Changes/);
    // On the diff again, for the picture.
    await userEvent.click(
      await canvas.findByRole("button", { name: /^README\.md modified/ }, slow),
    );
    await canvas.findByRole("button", { name: /^Stage hunk/ }, slow);
  },
});

/** One file, from the address, with its status line; its count of changes leads to Changes. */
export const AFile = meta.story({
  ...at("?tab=file:src/app.ts"),
  beforeEach: withChanges,
  play: async ({ canvas, canvasElement }) => {
    await reading(canvasElement, "app.ts");
    const line = within(canvas.getByRole("contentinfo", { name: "Status" }));
    await expect(await line.findByTestId("editor-status", {}, slow)).toHaveTextContent(
      "Ln 1, Col 1",
    );
    await fits(canvasElement);
    await userEvent.click(await line.findByRole("button", { name: /5 changes$/ }, slow));
    await listing(canvasElement, /^Changes/);
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await reading(canvasElement, "app.ts");
  },
});

/**
 * "Add to agent context" in the file's menu does what dragging its tab does:
 * the Workspace's chat opens over it, with the file as a chip on its composer.
 */
export const ToTheAgentsContext = meta.story({
  ...at("?tab=file:src/app.ts"),
  beforeEach: withWorkspace,
  play: async ({ canvas, canvasElement }) => {
    await reading(canvasElement, "app.ts");
    await userEvent.click(canvas.getByRole("button", { name: "File menu" }));
    await userEvent.click(
      await within(canvasElement.ownerDocument.body).findByRole("menuitem", {
        name: "Add to agent context",
      }),
    );
    const context = await canvas.findByRole("list", { name: "Context" }, slow);
    await expect(context).toHaveTextContent("app.ts");
    await expect(canvas.getByRole("heading", { name: chat.title, level: 2 })).toBeVisible();
    await fits(canvasElement);
    // The file is one step back.
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await reading(canvasElement, "app.ts");
  },
});

/** A Draft: Save is in the top bar. */
export const ADraft = meta.story({
  ...at("?tab=file:src/app.ts"),
  beforeEach: (context) => {
    withWorkspace(context);
    useDrafts
      .getState()
      .edit(draftKey(workspace.id, "src/app.ts"), "export const app = 1;\n", "0".repeat(64));
  },
  play: async ({ canvas, canvasElement }) => {
    await reading(canvasElement, "app.ts");
    await expect(canvas.getByRole("button", { name: "Save" })).toBeVisible();
    await waitFor(
      () => expect(canvasElement.querySelector(".view-lines")).toHaveTextContent("app = 1"),
      slow,
    );
    await fits(canvasElement);
  },
});

/** Close in its file's menu asks before the list shows. */
export const ClosingADraft = ADraft.extend({
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await reading(canvasElement, "app.ts");
    await userEvent.click(canvas.getByRole("button", { name: "File menu" }));
    await userEvent.click(await body.findByRole("menuitem", { name: "Close" }));
    const asking = await body.findByRole("dialog", { name: "Save your changes to app.ts?" });
    await userEvent.click(within(asking).getByRole("button", { name: "Don't save" }));
    await listing(canvasElement, /^Files/);
  },
});
