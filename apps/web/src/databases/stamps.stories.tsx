import { expect, waitFor } from "storybook/test";
import {
  body,
  editColumn,
  gardenJobs,
  known,
  phone,
  rowTitles,
} from "../../.storybook/database-story.ts";
import preview from "../../.storybook/preview.tsx";
import { jobs, property, tenRows } from "./database-samples.ts";

// When each row was created and last edited, which Loom notes by itself: two types of
// Property that are only read, and that any Database can be sorted by.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

/** By the clock of the computer, as nobody has told the time zone of another one. */
const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 5).getTime();
const rows = tenRows.slice(0, 4).map((row, index) => ({
  ...row,
  page: {
    ...row.page,
    // The last one is the newest, and the first one the last that was edited.
    createdAt: at(8 + index, 9 + index),
    updatedAt: index === 0 ? at(15, 8) : at(12 + index, 14),
  },
}));
const created = property(51, "Created", "created");
const edited = property(52, "Last edited", "edited");

/** Day and time as a Date has them, with nothing to press. */
export const InATable = meta.story({
  ...gardenJobs({ rows, properties: [jobs.who, created, edited] }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Today, 08:05")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: /^Last edited of/ })).toBeNull();
  },
});

export const InGerman = meta.story({
  ...gardenJobs({ rows, properties: [jobs.who, created, edited] }),
  globals: { language: "de-DE" },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Heute, 08:05")).toBeVisible();
  },
});

export const OnARowsPage = meta.story({
  ...gardenJobs({ rows, properties: [jobs.who, created, edited], at: rows[0]!.page }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Today, 08:05")).toBeVisible();
  },
});

/** It has neither: picked, one is made, and the View doesn't show it. */
export const SortedByWhenTheyWereCreated = meta.story({
  ...gardenJobs({ rows, properties: [jobs.who] }),
  play: async ({ canvas, userEvent, loaded }) => {
    const sort = await canvas.findByRole("button", { name: "Sort" });
    const before = rowTitles(canvas);
    await userEvent.click(sort);
    await userEvent.click(await body().findByRole("button", { name: "Sort by" }));
    await expect(body().getByRole("menuitem", { name: "Last edited" })).toBeVisible();
    await userEvent.click(body().getByRole("menuitem", { name: "Created" }));
    await expect(
      await body().findByRole("button", { name: "How Created sorts: Latest first" }),
    ).toBeVisible();
    // The rows are out of reach until the panel is closed.
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(rowTitles(canvas)).toEqual(before.toReversed()));
    const { properties, views } = known(loaded).setup;
    const made = properties.find(({ type }) => type === "created")!;
    await expect(views[0]!.shown).not.toContain(made.id);
  },
});

/** Nothing to set up but its name: no reminder, and no other type. */
export const ItsPanel = meta.story({
  ...gardenJobs({ rows, properties: [jobs.who, created] }),
  play: async ({ canvas, userEvent }) => {
    const panel = await editColumn(canvas, userEvent, "Created");
    await expect(panel.getByRole("button", { name: "Type: Created" })).toBeVisible();
    await expect(panel.queryByText("Remind me")).toBeNull();
  },
});

export const OnAPhone = meta.story({
  ...gardenJobs({
    rows,
    properties: [jobs.who, edited],
    views: [{ name: "Latest", sorts: [{ property: edited.id, down: true }] }],
  }),
  globals: phone,
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/Today, 08:05/)).toBeVisible();
  },
});
