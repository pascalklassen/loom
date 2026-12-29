import type { Project } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import { phone } from "../../.storybook/database-story.ts";
import { titleOf, type Canvas } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { garden, seedSidebar } from "../../.storybook/sidebar-data.ts";
import { projectsQuery } from "../projects/projects-query.ts";

// What Loom's own Templates make, just made from an empty Project's page: an ordinary
// Database under the Template's name, with the focus at its first row.

const { parameters, loaders } = appAt("/projects/garden");
const meta = preview.meta({
  parameters: { ...parameters, layout: "fullscreen" },
  loaders,
  beforeEach: seeded((queryClient: QueryClient) => {
    seedSidebar(queryClient);
    queryClient.setQueryData<Project[]>(projectsQuery.queryKey, (all) => [...all!, garden]);
  }),
});

type Played = {
  canvas: Canvas;
  userEvent: { click: (element: Element) => Promise<void> };
};

async function start({ canvas, userEvent }: Played, name: string) {
  const main = within(await canvas.findByRole("main"));
  await userEvent.click(await main.findByRole("button", { name }));
  await waitFor(async () => expect(await titleOf(canvas)).toHaveValue(name));
  await waitFor(() => expect(canvas.getByRole("button", { name: "New row" })).toHaveFocus());
}
/** The page itself scrolls, not the document. */
async function fits({ canvas }: Played) {
  const page = canvas.getByRole("main");
  await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
}

/** A board by Status, and the open ones by due date. */
export const Tasks = meta.story({
  play: async (played) => {
    await start(played, "Tasks");
    const { canvas } = played;
    for (const name of ["To do", "In progress", "Done"]) {
      await expect(canvas.getByRole("region", { name })).toBeVisible();
    }
  },
});

/** The same on a phone: one column, the others as pills. */
export const TasksOnAPhone = meta.story({
  globals: phone,
  play: async (played) => {
    await start(played, "Tasks");
    await fits(played);
  },
});

/** Its second View: what isn't done, the earliest first. */
export const TasksByDueDate = meta.story({
  play: async (played) => {
    await start(played, "Tasks");
    const { canvas, userEvent } = played;
    await userEvent.click(canvas.getByRole("tab", { name: "By due date" }));
    await expect(await canvas.findByRole("button", { name: /^Filter/ })).toHaveTextContent("1");
    await expect(canvas.getByRole("button", { name: /^Sort/ })).toHaveTextContent("1");
    await expect(canvas.getByRole("button", { name: "Due date Due" })).toBeVisible();
    // There is nothing yet that the filter could leave out.
    await expect(canvas.getByText("No rows yet.")).toBeVisible();
  },
});

/** The same on a phone, with a filter and a sorting beside New. */
export const TasksByDueDateOnAPhone = meta.story({
  globals: phone,
  play: async (played) => {
    await start(played, "Tasks");
    const { canvas, userEvent } = played;
    await userEvent.click(canvas.getByRole("tab", { name: "By due date" }));
    await expect(await canvas.findByRole("button", { name: "Filter 1" })).toBeVisible();
    await fits(played);
  },
});

/** One Page a day, the newest first. */
export const DailyNotes = meta.story({
  play: async (played) => {
    await start(played, "Daily notes");
    const { canvas } = played;
    await expect(canvas.getByRole("tab", { name: "Newest first" })).toBeVisible();
    await expect(canvas.getByText("No rows yet.")).toBeVisible();
  },
});

/** The same on a phone. */
export const DailyNotesOnAPhone = meta.story({
  globals: phone,
  play: async (played) => {
    await start(played, "Daily notes");
    await fits(played);
  },
});

/** A board of what to read, what is being read and what was; none of them is a Task. */
export const ReadingList = meta.story({
  play: async (played) => {
    await start(played, "Reading list");
    const { canvas } = played;
    for (const name of ["To read", "Reading", "Read"]) {
      await expect(canvas.getByRole("region", { name })).toBeVisible();
    }
    await expect(canvas.getByRole("tab", { name: "Every book" })).toBeVisible();
  },
});

/** The same on a phone. */
export const ReadingListOnAPhone = meta.story({
  globals: phone,
  play: async (played) => {
    await start(played, "Reading list");
    await fits(played);
  },
});
