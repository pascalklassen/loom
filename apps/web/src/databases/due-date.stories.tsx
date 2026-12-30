import type { Property } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within, type UserEventObject } from "storybook/test";
import { body, gardenJobs, known, names, phone, table } from "../../.storybook/database-story.ts";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { change } from "./database-query.ts";
import {
  databasePage,
  jobs,
  lateness,
  picked,
  ready,
  tenRows,
  tenTasks,
} from "./database-samples.ts";

// Which Date of a Database says when its Tasks are due: marked in that Date's column, or
// in the "…" of a View. What it is for is on "All tasks" (../tasks/all-tasks.stories.tsx).

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const rows = tenRows.map(({ page, values }, index) => ({
  page,
  values: { ...values, ...tenTasks[index]!.values },
}));
const properties = [picked.state, jobs.who, jobs.due, jobs.started];

/** The jobs in the garden, with their due date marked or not. */
const tasks = ({ marked, more = [] }: { marked: boolean; more?: Property[] }) => {
  const garden = gardenJobs({ rows, properties: [...properties, ...more] });
  return {
    ...garden,
    beforeEach: (context: { loaded: Loaded }) => {
      const undo = garden.beforeEach(context);
      if (marked) {
        change(context.loaded.queryClient as QueryClient, databasePage.id, (now) => ({
          ...now,
          setup: { ...now.setup, dueDate: jobs.due.id },
        }));
      }
      return undo;
    },
  };
};

type User = Pick<UserEventObject, "click" | "keyboard">;
const item = (name: string | RegExp) => body().findByRole("menuitem", { name });
const openMenu = async (canvas: Canvas, userEvent: User, name: string | RegExp) =>
  userEvent.click(within(await names(canvas)).getByRole("button", { name }));
/** The Dates that the "…" of the View offers, the marked one with "(now)". */
const openChoices = async (canvas: Canvas, userEvent: User): Promise<string[]> => {
  await userEvent.click(await canvas.findByRole("button", { name: "More for the View Table" }));
  (await item("Due date")).focus();
  await userEvent.keyboard("{ArrowRight}");
  await item("None");
  const menu = body().getAllByRole("menu").at(-1)!;
  return within(menu)
    .getAllByRole("menuitem")
    .map((each: HTMLElement) =>
      within(each).queryByLabelText("Now") ? `${each.textContent} (now)` : each.textContent,
    );
};
const dueDate = (loaded: Loaded) => known(loaded).setup.dueDate;

/** By the menu of its column, whose sign says so from then on. */
export const MarkedInItsColumn = meta.story({
  ...tasks({ marked: false }),
  play: async ({ canvas, loaded, userEvent }) => {
    await table(canvas);
    await openMenu(canvas, userEvent, "Due");
    await userEvent.click(await item("Due date"));
    await waitFor(() => expect(dueDate(loaded)).toBe(jobs.due.id));
    await expect(await body().findByText("Due is the due date now.")).toBeInTheDocument();
    await expect(
      within(await names(canvas)).getByRole("button", { name: "Due date Due" }),
    ).toBeVisible();
  },
});

/** Another Date in its place: the same item, there. The marked one has a tick. */
export const MenuOfTheDueDate = meta.story({
  ...tasks({ marked: true }),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await openMenu(canvas, userEvent, "Due date Due");
    await expect(within(await item("Due date Now")).getByLabelText("Now")).toBeVisible();
  },
});

/** In the "…" of the View: each Date, and none. It needs no column that shows. */
export const PickedInTheView = meta.story({
  ...tasks({ marked: true }),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await expect(await openChoices(canvas, userEvent)).toEqual(["Due (now)", "Started", "None"]);
  },
});

/** A Formula that gives a Date can be the due date as well, and one that gives none can't. */
export const AFormulasDay = meta.story({
  ...tasks({ marked: true, more: [ready, lateness.sign] }),
  play: async ({ canvas, loaded, userEvent }) => {
    await table(canvas);
    await expect(await openChoices(canvas, userEvent)).toEqual([
      "Due (now)",
      "Started",
      "Ready by",
      "None",
    ]);
    await userEvent.click(await item("Ready by"));
    await waitFor(() => expect(dueDate(loaded)).toBe(ready.id));
    await expect(
      within(await names(canvas)).getByRole("button", { name: "Due date Ready by" }),
    ).toBeInTheDocument();
  },
});

/** None of them: its Tasks stand under No date. */
export const NoDueDateAnyMore = meta.story({
  ...tasks({ marked: true }),
  play: async ({ canvas, loaded, userEvent }) => {
    await table(canvas);
    await openChoices(canvas, userEvent);
    await userEvent.click(await item("None"));
    await waitFor(() => expect(dueDate(loaded)).toBeUndefined());
    await expect(await body().findByText("Due is no longer the due date.")).toBeInTheDocument();
  },
});

/** Without a Status no row is a Task, so nothing asks when it is due. */
export const NotWithoutAStatus = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await openMenu(canvas, userEvent, "Due");
    await item(/^Move left/);
    await expect(body().queryByRole("menuitem", { name: "Due date" })).not.toBeInTheDocument();
  },
});

/** A list has no columns: the "…" is the way. */
export const DueDateOnAPhone = meta.story({
  ...tasks({ marked: true }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await canvas.findByRole("list", { name: "Table" });
    await expect(await openChoices(canvas, userEvent)).toEqual(["Due (now)", "Started", "None"]);
    // All of it is in sight, the tick at its end too.
    await waitFor(() => {
      const { left, right } = body().getAllByRole("menu").at(-1)!.getBoundingClientRect();
      return expect([left >= 0, right <= innerWidth]).toEqual([true, true]);
    });
  },
});
