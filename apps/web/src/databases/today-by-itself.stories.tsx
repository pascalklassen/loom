import type { Property, TodayWhen } from "@loom/contract";
import { expect, waitFor, type UserEventObject } from "storybook/test";
import { body, editColumn, gardenJobs, known, phone } from "../../.storybook/database-story.ts";
import type { Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { finished, jobs, picked, tenToFinish } from "./database-samples.ts";

// A Date that Loom fills in: in each new row, and as another Property of the row changes.
// What a row then holds is the server's to say, so here is how it is set up.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const { state } = picked;
const itself = (todayWhen?: TodayWhen, others: readonly Property[] = [state, jobs.hours]) =>
  gardenJobs({
    rows: tenToFinish,
    properties: [...others, { ...finished, ...(todayWhen ? { todayWhen } : {}) }],
  });
const whenNow = (loaded: Loaded) =>
  known(loaded).setup.properties.find(({ id }) => id === finished.id)?.todayWhen;
const add = async (userEvent: Pick<UserEventObject, "click">, label: string, name: string) => {
  await userEvent.click(body().getByRole("button", { name: label }));
  await userEvent.click(await body().findByRole("menuitem", { name }));
};

/** Nothing comes by itself until it is ticked. */
export const InEachNewRow = meta.story({
  ...itself(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Finished");
    const tick = panel.getByRole("checkbox", { name: "Today in each new row" });
    await expect(tick).not.toBeChecked();
    await userEvent.click(tick);
    await waitFor(() => expect(whenNow(loaded)).toEqual({ made: true, changed: [] }));
    await expect(tick).toBeChecked();
  },
});

/** A line for each Property that it follows. */
export const WhenAnotherChanges = meta.story({
  ...itself(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Finished");
    await add(userEvent, "Today when another Property changes", "State");
    await panel.findByRole("list", { name: "Today when one of these changes" });
    await add(userEvent, "Another Property", "Hours");
    await waitFor(() =>
      expect(whenNow(loaded)).toEqual({ made: false, changed: [state.id, jobs.hours.id] }),
    );
    // There is no other left.
    await expect(panel.queryByRole("button", { name: "Another Property" })).toBeNull();
  },
});

export const StopsGoingByOne = meta.story({
  ...itself(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Finished");
    await add(userEvent, "Today when another Property changes", "State");
    await add(userEvent, "Another Property", "Hours");
    await userEvent.click(await panel.findByRole("button", { name: "Stop going by State" }));
    await waitFor(() => expect(whenNow(loaded)).toEqual({ made: false, changed: [jobs.hours.id] }));
  },
});

/** One in the Trash is skipped, and comes back from there. */
export const WhatItFollowedWasDeleted = meta.story({
  ...itself({ made: true, changed: [jobs.hours.id] }, [state, { ...jobs.hours, deleted: true }]),
  play: async ({ canvas, userEvent }) => {
    const panel = await editColumn(canvas, userEvent, "Finished");
    await expect(panel.getByText(/was deleted, so this is skipped\./)).toBeVisible();
    await expect(panel.getByRole("button", { name: "Restore Hours" })).toBeVisible();
  },
});

export const OnAPhone = meta.story({
  ...itself({ made: true, changed: [state.id, jobs.hours.id] }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "More for the View Table" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Properties" }));
    await userEvent.click(await body().findByRole("button", { name: "Finished" }));
    await expect(
      await body().findByRole("list", { name: "Today when one of these changes" }),
    ).toBeVisible();
  },
});
