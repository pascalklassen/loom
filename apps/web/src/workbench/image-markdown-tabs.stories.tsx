import type { WorkbenchLayout, Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { sampleSessions } from "../chats/chat-samples.ts";
import { monacoReady, peekMonaco } from "../code/monaco.ts";
import { draftKey, useDrafts } from "../files/drafts.ts";
import { seedCheckoutFiles, seedSampleDocument } from "../files/file-samples.ts";
import { useMarkdownView } from "../files/markdown-tab.tsx";
import { seedWorkspaceStream, workspacesQuery } from "../workspaces/workspaces-query.ts";
import { layoutQueryKey } from "./layout-query.ts";
import { panelId, panelTitle, type CodeParams } from "./panel-kinds.ts";

// Image and markdown tabs in the whole workbench: a tree click opens an image
// in an image tab and markdown rendered; the markdown tab turns to its source
// in Monaco, which edits into a draft like any file; a link in it opens the
// file it names; and a stored layout reopens both kinds as they were. Images
// come from a bundled sample (`.storybook/preview.tsx`).

const chat = sampleSessions[1]!;

const workspace: Workspace = {
  id: "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
  projectId: "loom",
  title: "Write the guide",
  state: "open",
  worktree: {
    path: "D:\\loom-worktrees\\loom\\write-the-guide",
    branch: "loom/write-the-guide",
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
  createdAt: 1,
  updatedAt: 1,
};

/** Drafts persist in the browser, and the markdown view is kept per file: each story starts without either. */
function resetViews() {
  useDrafts.setState({ drafts: {} });
  useMarkdownView.setState({ source: {} });
}

const meta = preview.meta({
  tags: ["ai-generated"],
  parameters: { layout: "fullscreen" },
  beforeEach: () => {
    resetViews();
    const unseed = seedWorkspaceStream({
      workspace,
      output: { setup: "", check: "" },
      sessions: [],
    });
    return () => {
      unseed();
      resetViews();
    };
  },
});

const slow = { timeout: 5000 };

/** The Project's main checkout, its README the sample document. */
const atTheProject = seeded((queryClient) =>
  seedSampleDocument(queryClient, { projectId: "loom" }),
);

/** The Workspace, with the default layout unless one is given, its README the sample document. */
function atTheWorkspace(layout: WorkbenchLayout | null = null) {
  return seeded((queryClient: QueryClient) => {
    queryClient.setQueryData(workspacesQuery.queryKey, [workspace]);
    queryClient.setQueryData(layoutQueryKey(workspace.id), layout);
    seedCheckoutFiles(queryClient, { workspaceId: workspace.id });
    seedSampleDocument(queryClient, { workspaceId: workspace.id });
  });
}

/** The Files panel's tree, inside its shadow root, once it has drawn its rows. */
async function filesTree(canvasElement: HTMLElement) {
  const host = await waitFor(() => {
    const found = canvasElement.querySelector("file-tree-container");
    if (!found?.shadowRoot?.querySelector('[role="treeitem"]')) throw new Error("No rows yet");
    return found;
  }, slow);
  return within(host.shadowRoot as unknown as HTMLElement);
}

/** The rendered document of `path`, once it shows. */
function renderedDocument(canvasElement: HTMLElement, path: string) {
  return within(canvasElement).findByRole("document", { name: path }, slow);
}

/** The text Monaco shows for the file view, once it has loaded. */
async function editorText(canvasElement: HTMLElement, containing?: string): Promise<string> {
  return waitFor(() => {
    const editor = canvasElement.querySelector('[data-code-surface="file-view"]');
    expect(editor).toHaveAttribute("aria-busy", "false");
    const lines = [...(editor?.querySelectorAll(".view-lines") ?? [])];
    // Monaco draws spaces as no-break spaces.
    const text = lines
      .map((line) => line.textContent ?? "")
      .join("\n")
      .replaceAll("\u00a0", " ");
    // Monaco draws its lines a moment after it mounts: wait for what is asked.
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

/** A tree click opens markdown rendered: headings, a task list, a table, and code highlighted by Shiki. */
export const OpeningMarkdown = meta.story({
  ...appAt("/projects/loom/code?panel=files"),
  beforeEach: atTheProject,
  play: async ({ canvas, canvasElement }) => {
    const tree = await filesTree(canvasElement);
    await userEvent.click(tree.getByRole("treeitem", { name: "README.md" }));
    await expect(
      await canvas.findByRole("tab", { name: "README.md", selected: true }, slow),
    ).toBeVisible();
    const document = within(await renderedDocument(canvasElement, "README.md"));
    await expect(
      document.getByRole("heading", { level: 1, name: "loom-reimagined" }),
    ).toBeVisible();
    await expect(document.getByRole("checkbox", { name: "Done" })).toBeChecked();
    await expect(document.getByRole("cell", { name: "pnpm check" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Rendered" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // Highlighted: Shiki's spans carry each theme's colour as a variable.
    await waitFor(() => {
      const block = canvasElement.querySelector('pre.shiki[data-language="ts"]');
      expect(block?.querySelector("span[style*='--shiki']")).not.toBeNull();
    }, slow);
    // An image of the checkout shows; it loads from the image route (here, the sample).
    await expect(document.getByRole("img", { name: "The logo" })).toBeVisible();
  },
});

/**
 * The Source toggle shows the file in Monaco, read-only in a main checkout;
 * Rendered turns it back.
 */
export const TheSource = meta.story({
  ...appAt("/projects/loom/code?tab=markdown:README.md&panel=files"),
  // Monaco first loads in the play function otherwise, slower than a step waits.
  loaders: [async () => void (await monacoReady())],
  beforeEach: atTheProject,
  play: async ({ canvas, canvasElement }) => {
    await renderedDocument(canvasElement, "README.md");
    await userEvent.click(canvas.getByRole("button", { name: "Source" }));
    await expect(canvas.getByRole("button", { name: "Source" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await editorText(canvasElement, "# loom-reimagined");
    await expect(canvas.getByText(/Read-only: this is the Project's main checkout/)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Rendered" }));
    await expect(
      within(await renderedDocument(canvasElement, "README.md")).getByRole("heading", {
        level: 1,
      }),
    ).toBeVisible();
  },
});

/**
 * In a Workspace the source is edited like any file: typing starts a draft,
 * the tab says it has unsaved changes, and Rendered shows the draft.
 */
export const EditingTheSource = meta.story({
  ...appAt(`/projects/loom/workspaces/${workspace.id}/code?tab=markdown:README.md&panel=files`),
  // Monaco first loads in the play function otherwise, slower than a step waits.
  loaders: [async () => void (await monacoReady())],
  beforeEach: atTheWorkspace(),
  play: async ({ canvas, canvasElement }) => {
    await renderedDocument(canvasElement, "README.md");
    await userEvent.click(canvas.getByRole("button", { name: "Source" }));
    await editorText(canvasElement);
    await expect(
      canvasElement.querySelector('[data-code-surface="file-view"][data-editable]'),
    ).not.toBeNull();
    // Typed as Monaco types a key: its own "type" command on the focused editor.
    const editor = await editorOf("/README.md");
    editor.focus();
    editor.trigger("keyboard", "type", { text: "A draft line.\n\n" });

    const tab = canvas.getByRole("tab", { name: "README.md" });
    await waitFor(() => expect(tab).toHaveAccessibleDescription("Unsaved changes"));
    await expect(useDrafts.getState().drafts[draftKey(workspace.id, "README.md")]?.content).toMatch(
      /^A draft line\./,
    );

    await userEvent.click(canvas.getByRole("button", { name: "Rendered" }));
    await expect(
      await within(await renderedDocument(canvasElement, "README.md")).findByText("A draft line."),
    ).toBeVisible();
  },
});

/** A link to another file of the checkout opens it in a tab, rendered when it is markdown. */
export const FollowingALink = meta.story({
  ...appAt("/projects/loom/code?tab=markdown:README.md&panel=files"),
  beforeEach: atTheProject,
  play: async ({ canvas, canvasElement }) => {
    const document = within(await renderedDocument(canvasElement, "README.md"));
    await userEvent.click(document.getByRole("button", { name: "UI decisions" }));
    await expect(
      await canvas.findByRole("tab", { name: "ui-and-editor.md", selected: true }, slow),
    ).toBeVisible();
    await expect(
      await renderedDocument(canvasElement, "docs/decisions/ui-and-editor.md"),
    ).toBeVisible();
  },
});

/** A tree click opens an image in an image tab, fitted. */
export const OpeningAnImage = meta.story({
  ...appAt("/projects/loom/code?panel=files"),
  play: async ({ canvas, canvasElement }) => {
    const tree = await filesTree(canvasElement);
    await userEvent.click(tree.getByRole("treeitem", { name: "logo.png" }));
    await expect(
      await canvas.findByRole("tab", { name: "logo.png", selected: true }, slow),
    ).toBeVisible();
    const view = await canvas.findByRole("group", { name: "logo.png" }, slow);
    await waitFor(() => expect(view).toHaveAttribute("aria-busy", "false"), slow);
    await expect(within(view).getByRole("img", { name: "logo.png" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Fit" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  },
});

/** A layout that keeps a markdown tab and an image tab, the image active, with their views. */
function layoutWithBothKinds(views: Pick<CodeParams, "view" | "zoom"> = {}): WorkbenchLayout {
  const tabs: CodeParams[] = [
    { kind: "markdown", path: "README.md", ...(views.view ? { view: views.view } : {}) },
    { kind: "image", path: "logo.png", ...(views.zoom ? { zoom: views.zoom } : {}) },
  ];
  const panels: WorkbenchLayout["dockview"]["panels"] = {};
  for (const params of [{ kind: "files" } satisfies CodeParams, ...tabs]) {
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
              size: 260,
              data: { id: "1", views: ["files"], activeView: "files", hideHeader: true },
            },
            {
              type: "leaf",
              size: 940,
              data: { id: "main", views: tabs.map(panelId), activeView: "image:logo.png" },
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

/** The stored layout's params record each tab's kind: reopened, the image and the markdown come back as they were. */
export const ReopeningBothKinds = meta.story({
  ...appAt(`/projects/loom/workspaces/${workspace.id}/code?panel=files`),
  beforeEach: atTheWorkspace(layoutWithBothKinds()),
  play: async ({ canvas, canvasElement }) => {
    const view = await canvas.findByRole("group", { name: "logo.png" }, slow);
    await waitFor(() => expect(view).toHaveAttribute("aria-busy", "false"), slow);
    await userEvent.click(canvas.getByRole("tab", { name: "README.md" }));
    await expect(
      within(await renderedDocument(canvasElement, "README.md")).getByRole("heading", {
        level: 1,
        name: "loom-reimagined",
      }),
    ).toBeVisible();
  },
});

/**
 * A tab's view is in its params: a markdown tab left on its source and an
 * image left at its actual size reopen that way.
 */
export const ReopeningTheirViews = meta.story({
  ...appAt(`/projects/loom/workspaces/${workspace.id}/code?panel=files`),
  beforeEach: atTheWorkspace(layoutWithBothKinds({ view: "source", zoom: 1 })),
  play: async ({ canvas, canvasElement }) => {
    const view = await canvas.findByRole("group", { name: "logo.png" }, slow);
    await waitFor(() => expect(view).toHaveAttribute("aria-busy", "false"), slow);
    await expect(canvas.getByRole("button", { name: "Actual size" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(canvas.getByRole("tab", { name: "README.md" }));
    await expect(await canvas.findByRole("button", { name: "Source" }, slow)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await waitFor(
      () =>
        expect(canvasElement.querySelector('[data-code-surface="file-view"]')).toHaveAttribute(
          "aria-busy",
          "false",
        ),
      slow,
    );
  },
});
