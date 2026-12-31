import type { QueryClient } from "@tanstack/react-query";
import { expect, fireEvent, screen, waitFor, within } from "storybook/test";
import { cornerMore } from "../../.storybook/app-at.ts";
import { gardenJobs, rowTitles, table } from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import {
  textOf,
  titleOf,
  writingOn,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { ids } from "../../.storybook/sidebar-data.ts";
import { databasePage, tenRows } from "../databases/database-samples.ts";
import { orpc } from "../rpc/client.ts";
import { docOf, line, pageIds, samplePage } from "./page-samples.ts";

// Duplicating: a Page from its own "…", from its row in the sidebar and by its command, a
// whole Database, and a row of one from its list and from the card beside it.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const [pruned, mended] = tenRows.map(({ page }) => page.title) as [string, string];
const shed = samplePage(pageIds.plan, "Build a shed", 1, { icon: "🛖" });
const onAPage = writingOn(shed, docOf(line("Ask about the timber.")));
const copied = "Build a shed (2)";

const item = () => screen.findByRole("menuitem", { name: "Duplicate" });
const said = async (title: string) => {
  const words = await screen.findByText(`Duplicated as “${title}”`);
  await waitFor(() => expect(words).toBeVisible());
};
const inTree = (canvas: Canvas) => within(canvas.getByRole("list", { name: "Projects" }));

const rowInTree = async (canvas: Canvas, title: string, pick: (on: Element) => Promise<void>) => {
  const row = await inTree(canvas).findByRole("link", { name: title });
  const { left, bottom } = row.getBoundingClientRect();
  fireEvent.contextMenu(row, { clientX: left + 24, clientY: bottom - 8 });
  const offered = screen.getAllByRole("menuitem");
  await expect(offered[offered.indexOf(await item()) - 1]).toHaveTextContent(/^Move to…/);
  await pick(await item());
};
/** The same story with a server that answers like this. */
const answering = <Story extends { beforeEach: (context: { loaded: Loaded }) => unknown }>(
  story: Story,
  mutationFn: () => Promise<never>,
) => ({
  ...story,
  beforeEach: (context: { loaded: Loaded }) => {
    const undo = story.beforeEach(context) as () => void;
    (context.loaded.queryClient as QueryClient).setMutationDefaults(
      orpc.page.duplicate.mutationKey(),
      { mutationFn },
    );
    return undo;
  },
});

/** The copy opens, with what the Page says. */
export const APage = meta.story({
  ...onAPage,
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await userEvent.click(await cornerMore(canvas));
    await userEvent.click(await item());
    await waitFor(async () => expect(await titleOf(canvas)).toHaveValue(copied));
    await expect(await textOf(canvas)).toHaveTextContent("Ask about the timber.");
    await said(copied);
  },
});

/** Undo takes the copy away and shows the Page again that it was made from. */
export const Undone = meta.story({
  ...onAPage,
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await userEvent.click(await cornerMore(canvas));
    await userEvent.click(await item());
    await waitFor(async () => expect(await titleOf(canvas)).toHaveValue(copied));
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(async () => expect(await titleOf(canvas)).toHaveValue(shed.title));
    await waitFor(() => expect(inTree(canvas).queryByRole("link", { name: copied })).toBeNull());
  },
});

/** From Search, by its command. */
export const ByItsCommand = meta.story({
  ...onAPage,
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    fireEvent.keyDown(document.body, { key: "k", code: "KeyK", ctrlKey: true });
    await userEvent.click(await screen.findByRole("combobox"));
    await userEvent.keyboard("duplicate the");
    await userEvent.click(await screen.findByRole("option", { name: /^Duplicate the Page/ }));
    await waitFor(async () => expect(await titleOf(canvas)).toHaveValue(copied));
    await said(copied);
  },
});

/** A large one takes a moment: a line says so, and a second press makes no second copy. */
export const WhileItIsMade = meta.story({
  ...answering(onAPage, () => new Promise<never>(() => {})),
  play: async ({ canvas, userEvent, loaded }) => {
    await textOf(canvas);
    await rowInTree(canvas, shed.title, userEvent.click);
    const words = await screen.findByText(`Duplicating “${shed.title}”…`);
    await waitFor(() => expect(words).toBeVisible());
    await rowInTree(canvas, shed.title, userEvent.click);
    await expect((loaded.queryClient as QueryClient).isMutating()).toBe(1);
  },
});

/** The server refuses, and a line says why. */
export const Refused = meta.story({
  ...answering(onAPage, async () => {
    throw new Error("The database is locked.");
  }),
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await rowInTree(canvas, shed.title, userEvent.click);
    const words = await screen.findByText(`Couldn't duplicate “${shed.title}”`);
    await waitFor(() => expect(words).toBeVisible());
    await expect(screen.getByText("The database is locked.")).toBeVisible();
    await expect(screen.queryByText(/^Duplicating/)).toBeNull();
  },
});

/** From its row the person stays where they are. */
export const FromTheSidebar = meta.story({
  ...onAPage,
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await rowInTree(canvas, shed.title, userEvent.click);
    await inTree(canvas).findByRole("link", { name: copied });
    await expect(await titleOf(canvas)).toHaveValue(shed.title);
    await said(copied);
  },
});

export const ADatabase = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await rowInTree(canvas, databasePage.title, userEvent.click);
    const copy = `${databasePage.title} (2)`;
    await inTree(canvas).findByRole("link", { name: copy });
    await said(copy);
  },
});

/** A closed Workspace takes no more Pages, so no copy either. */
export const InAClosedWorkspace = meta.story({
  ...gardenJobs({ workspaceId: ids.closed }),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await userEvent.click(canvas.getByRole("button", { name: `More for ${mended}` }));
    const withheld = await screen.findByRole("menuitem", { name: /^Duplicate/ });
    await expect(withheld).toHaveAttribute("aria-disabled", "true");
    await expect(withheld).toHaveTextContent("Its Workspace is closed.");
  },
});

/** It stands right under the row, with the same values. */
export const ARow = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await userEvent.click(canvas.getByRole("button", { name: `More for ${mended}` }));
    await userEvent.click(await item());
    const copy = `${mended} (2)`;
    await waitFor(() => expect(rowTitles(canvas).slice(0, 3)).toEqual([pruned, mended, copy]));
    await expect(canvas.getByRole("link", { name: copy }).closest("tr")).toHaveTextContent("Kim");
    await said(copy);
  },
});

/** From the card beside the list, the copy opens there. */
export const ARowBesideItsList = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("link", { name: mended }));
    const card = await canvas.findByRole("complementary", { name: "Row" });
    await userEvent.click(within(card).getByRole("button", { name: `More for ${mended}` }));
    await userEvent.click(await item());
    await waitFor(() =>
      expect(within(card).getByRole("textbox", { name: "Page title" })).toHaveValue(
        `${mended} (2)`,
      ),
    );
    await expect(within(card).getByRole("heading", { name: "3 of 11" })).toBeVisible();
  },
});
