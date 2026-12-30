import type { GitStatus, Workspace } from "@loom/contract";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { monacoReady } from "../code/monaco.ts";
import { draftKey, useDrafts } from "../files/drafts.ts";
import { foundLoom, seedCheckoutFiles, seedFound } from "../files/file-samples.ts";
import { conflictedStatus, mixedStatus, seedGit } from "../git/git-samples.ts";
import { seedWorkspaceStream, workspacesQuery } from "../workspaces/workspaces-query.ts";
import { layoutQueryKey } from "./layout-query.ts";

// Code in German, where the words are longest: a Workspace's Changes with a diff, its files
// with a Draft, Search, the menus of a tab and of a file, and the same on a phone. Monaco's
// own words stay English here: they are read once, as the page loads.

const workspace: Workspace = {
  id: "6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e6f",
  projectId: "loom",
  title: "Bestellung beschleunigen",
  state: "open",
  worktree: {
    path: "D:\\loom-worktrees\\loom\\bestellung-beschleunigen",
    branch: "loom/bestellung-beschleunigen",
    baseBranch: "main",
    branchKept: null,
    notes: [],
  },
  sessionId: null,
  setup: null,
  check: null,
  landing: null,
  source: null,
  lastError: null,
  createdAt: 1,
  updatedAt: 1,
};

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  globals: { language: "de-DE" },
  // A file tab first suspends while Monaco loads, in the play function's click otherwise.
  loaders: [async () => void (await monacoReady())],
  beforeEach: () => {
    useDrafts.setState({ drafts: {} });
    const unseed = seedWorkspaceStream({
      workspace,
      output: { setup: "", check: "" },
      sessions: [],
    });
    return () => {
      unseed();
      useDrafts.setState({ drafts: {} });
    };
  },
});

const onAPhone = { language: "de-DE", viewport: { value: "phone" } };
const slow = { timeout: 5000 };

const at = (search: string) => appAt(`/projects/loom/workspaces/${workspace.id}/code?${search}`);

/** The Workspace and its files in the cache, with what a story adds. */
const having = ({ status, draftFrom }: { status?: GitStatus; draftFrom?: string } = {}) =>
  seeded((queryClient) => {
    const checkout = { workspaceId: workspace.id };
    queryClient.setQueryData(workspacesQuery.queryKey, [workspace]);
    queryClient.setQueryData(layoutQueryKey(checkout), null);
    seedCheckoutFiles(queryClient, checkout);
    seedFound(queryClient, checkout, "loom", foundLoom);
    if (status) seedGit(queryClient, workspace.id, status);
    if (draftFrom) {
      const text = 'export const app = "loom, bearbeitet";\n';
      useDrafts.getState().edit(draftKey(workspace.id, "src/app.ts"), text, draftFrom);
    }
  });

/** The hash the sample files read with, and that of another version on disk. */
const onDisk = "0".repeat(64);
const changedOnDisk = "f".repeat(64);

const inBody = (canvasElement: HTMLElement) => within(canvasElement.ownerDocument.body);

/** Changes beside the diff of a file that is staged in part. */
export const ChangesAndADiff = meta.story({
  ...at("tab=diff:src/count-lines.ts&panel=changes"),
  beforeEach: having({ status: mixedStatus }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("list", { name: /^Gestagt/ }, slow)).toBeVisible();
    await expect(canvas.getByRole("list", { name: /^Nicht gestagt|^Änderungen/ })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Alle unstagen" })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: "README.md stagen" })).toBeEnabled();
    const which = await canvas.findByRole("group", { name: "Welche Änderung" }, slow);
    await expect(within(which).getByRole("button", { name: "Nicht gestagt" })).toBeVisible();
    const hunks = await canvas.findAllByRole("button", { name: /^Abschnitt stagen, Zeile/ }, slow);
    await expect(hunks.length).toBeGreaterThan(0);
  },
});

/** Files with a conflict come first, each marked as solved by hand. */
export const Conflicts = meta.story({
  ...at("tab=file:README.md&panel=changes"),
  beforeEach: having({ status: conflictedStatus }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("list", { name: /^Konflikte/ }, slow)).toBeVisible();
    await expect(canvas.getAllByRole("button", { name: /als gelöst markieren$/ })[0]).toBeVisible();
  },
});

/** The file changed on disk under a Draft: the bar's three answers. */
export const ChangedOnDisk = meta.story({
  ...at("tab=file:src/app.ts&panel=files"),
  beforeEach: having({ draftFrom: changedOnDisk }),
  play: async ({ canvas }) => {
    const bar = await canvas.findByRole("group", { name: "Auf der Festplatte geändert" }, slow);
    for (const name of ["Meine behalten", "Andere übernehmen", "Vergleichen"]) {
      await expect(within(bar).getByRole("button", { name })).toBeEnabled();
    }
  },
});

/** Closing a Draft asks. */
export const AskingToSave = meta.story({
  ...at("tab=file:src/app.ts&panel=files"),
  beforeEach: having({ draftFrom: onDisk }),
  play: async ({ canvas, canvasElement }) => {
    const tab = await canvas.findByRole("tab", { name: "app.ts" }, slow);
    await expect(tab).toHaveAccessibleDescription("Ungespeicherte Änderungen");
    await userEvent.pointer({ keys: "[MouseMiddle]", target: within(tab).getByText("app.ts") });
    const asking = await inBody(canvasElement).findByRole("dialog", {
      name: "Deine Änderungen an app.ts speichern?",
    });
    await expect(within(asking).getByRole("button", { name: "Nicht speichern" })).toBeVisible();
  },
});

/** A tab's menu, its longest words beside their shortcuts. */
export const ATabsMenu = meta.story({
  // Radix hides the page behind an open menu from screen readers and keeps the focus in the menu.
  parameters: {
    ...at("tab=file:src/app.ts&panel=files").parameters,
    a11y: { config: { rules: [{ id: "aria-hidden-focus", enabled: false }] } },
  },
  beforeEach: having(),
  play: async ({ canvas, canvasElement }) => {
    const tab = await canvas.findByRole("tab", { name: "app.ts" }, slow);
    await userEvent.pointer({ keys: "[MouseRight]", target: within(tab).getByText("app.ts") });
    const menu = await inBody(canvasElement).findByRole("menu", { name: "Menü von app.ts" });
    await expect(within(menu).getByRole("menuitem", { name: /^Tab anheften/ })).toBeVisible();
    await expect(
      within(menu).getByRole("menuitem", { name: /^Rechts davon schließen/ }),
    ).toBeVisible();
  },
});

/** Results of Search in Code. */
export const Searching = meta.story({
  ...at("tab=file:src/app.ts&panel=search"),
  beforeEach: having(),
  play: async ({ canvas }) => {
    const box = await canvas.findByRole("textbox", { name: "Im Code suchen" }, slow);
    await userEvent.type(box, "loom");
    await expect(await canvas.findByText("3 Zeilen in 3 Dateien", undefined, slow)).toBeVisible();
  },
});

/** Nothing on the page is wider than the phone: no sideways scroll. */
async function fits(canvasElement: HTMLElement) {
  const page = canvasElement.ownerDocument.documentElement;
  await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
}

/** Changes on a phone, under the switch between the three lists. */
export const ChangesOnAPhone = meta.story({
  ...at("panel=changes"),
  globals: onAPhone,
  beforeEach: having({ status: mixedStatus }),
  play: async ({ canvas, canvasElement }) => {
    const lists = await canvas.findByRole("group", { name: "Anzeigen" }, slow);
    await expect(within(lists).getByRole("button", { name: /^Änderungen/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(
      await canvas.findByRole("button", { name: /^README\.md geändert/ }, slow),
    ).toBeVisible();
    await fits(canvasElement);
  },
});

/** One diff on a phone: each hunk says its lines beside its button. */
export const ADiffOnAPhone = meta.story({
  ...at("tab=diff:README.md"),
  globals: onAPhone,
  beforeEach: having({ status: mixedStatus }),
  play: async ({ canvas, canvasElement }) => {
    await canvas.findByRole("button", { name: /^Abschnitt stagen/ }, slow);
    await fits(canvasElement);
  },
});

/** One file on a phone, with its status line. */
export const AFileOnAPhone = meta.story({
  ...at("tab=file:src/app.ts"),
  globals: onAPhone,
  beforeEach: having({ status: mixedStatus, draftFrom: onDisk }),
  play: async ({ canvas, canvasElement }) => {
    const line = within(await canvas.findByRole("contentinfo", { name: "Status" }, slow));
    await waitFor(
      () => expect(line.getByTestId("editor-status")).toHaveTextContent("Z. 1, Sp. 1"),
      slow,
    );
    await expect(line.getByRole("button", { name: /5 Änderungen$/ })).toBeVisible();
    await fits(canvasElement);
  },
});
