import { expect, fireEvent, screen, waitFor, within } from "storybook/test";
import { cornerMore } from "../../.storybook/app-at.ts";
import { gardenJobs, rowTitles, table } from "../../.storybook/database-story.ts";
import { textOf, titleOf, writingOn, type Canvas } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { tenRows } from "../databases/database-samples.ts";
import { docOf, line, pageIds, samplePage } from "./page-samples.ts";

// Duplicating: a Page from its own "…" and from its row in the sidebar, a row of a
// Database from its list and from the card beside it.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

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

/** From its row the person stays where they are, and Undo takes the copy away. */
export const FromTheSidebar = meta.story({
  ...onAPage,
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    const row = await inTree(canvas).findByRole("link", { name: shed.title });
    const { left, bottom } = row.getBoundingClientRect();
    fireEvent.contextMenu(row, { clientX: left + 24, clientY: bottom - 8 });
    await userEvent.click(await item());
    await inTree(canvas).findByRole("link", { name: copied });
    await expect(await titleOf(canvas)).toHaveValue(shed.title);
    await said(copied);
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(inTree(canvas).queryByRole("link", { name: copied })).toBeNull());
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
