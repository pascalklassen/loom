import type { StoredValue } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within, type userEvent as user } from "storybook/test";
import {
  body,
  editColumn,
  gardenJobs,
  known,
  phone,
  rowTitles,
  valueOf,
} from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import {
  jobs,
  picked,
  tenRows,
  tenTasks,
  type SampleRow,
  type SampleView,
} from "./database-samples.ts";
import { fourSprints, seedSprints, sprint } from "./sprint-samples.ts";

// Sprints of a Database of Tasks: rows of another Database, each from a day to a day. Which
// one is the current one follows from today, and a View can ask for it.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const { state } = picked;
const { who } = jobs;
const [, last, current, next] = fourSprints;
const [prune, fence, seeds, greenhouse, compost, shears, path, butt] = tenRows as [
  ...SampleRow[],
] & { length: 10 };

const inSprint = new Map<SampleRow, SampleRow>([
  [prune!, last],
  [fence!, last],
  [compost!, last],
  [butt!, last],
  [seeds!, current],
  [greenhouse!, current],
  [shears!, current],
  [path!, next],
]);
const rows: SampleRow[] = tenRows.map((row, index) => {
  const values: Record<string, StoredValue> = { ...row.values, ...tenTasks[index]!.values };
  const its = inSprint.get(row);
  if (its) values[sprint.id] = [its.page.id];
  return { page: row.page, values };
});

/** The jobs in the garden, with their sprints or, with `sprints` false, before there are any. */
function inSprints(
  views: SampleView[] = [{ name: "Jobs" }],
  { sprints = true, held = rows }: { sprints?: boolean; held?: SampleRow[] } = {},
) {
  const properties = [state, who, ...(sprints ? [sprint] : [])];
  const story = gardenJobs({ rows: sprints ? held : tenTasks, properties, views });
  return {
    ...story,
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      const undo = story.beforeEach({ loaded });
      if (sprints) seedSprints(loaded.queryClient as QueryClient);
      return undo;
    },
  };
}
const boardOf = (test: "current-sprint" | "last-sprint"): SampleView => ({
  name: "Current sprint",
  layout: "board",
  by: state.id,
  shown: [who.id, sprint.id],
  filters: [{ property: sprint.id, test }],
});

const openMenu = async (canvas: Canvas, userEvent: Pick<typeof user, "click">) =>
  await userEvent.click(await canvas.findByRole("button", { name: /^More for the View/ }));

/** The Tasks of the sprint that today is in, by their Status. */
export const CurrentSprint = meta.story({
  ...inSprints([boardOf("current-sprint")]),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Order seed potatoes")).toBeVisible();
    await expect(canvas.getByText("Sharpen the shears")).toBeVisible();
    await expect(canvas.queryByText("Mend the fence")).toBeNull();
    await expect(canvas.queryByText("Lay the new path")).toBeNull();
  },
});

export const CurrentSprintOnAPhone = meta.story({
  ...inSprints([{ name: "Current sprint", filters: boardOf("current-sprint").filters! }]),
  globals: phone,
});

/** A filter asks for the current sprint, the next or the last one, whichever that is by then. */
export const AskingForOne = meta.story({
  ...inSprints([{ name: "Jobs", filters: [{ property: sprint.id, test: "current-sprint" }] }]),
  play: async ({ canvas, userEvent }) => {
    await waitFor(() => expect(rowTitles(canvas)).toHaveLength(3));
    await userEvent.click(await canvas.findByRole("button", { name: /^Filter/ }));
    const panel = within(await body().findByRole("dialog", { name: "Filter" }));
    await userEvent.click(await panel.findByRole("button", { name: /is the current one/ }));
    await userEvent.click(await body().findByRole("menuitem", { name: "is the last one" }));
    await expect(await panel.findByRole("button", { name: /is the last one/ })).toBeVisible();
    await expect(await canvas.findByText("Mend the fence")).toBeVisible();
  },
});

/** Tasks the last sprint left open go on in the current one, in one act. */
export const MovingOpenTasks = meta.story({
  ...inSprints(),
  play: async ({ canvas, userEvent, loaded }) => {
    await openMenu(canvas, userEvent);
    await userEvent.click(
      await body().findByRole("menuitem", { name: "Move 2 open Tasks to the current sprint" }),
    );
    await waitFor(() => expect(valueOf(loaded, fence!, sprint)).toEqual([current.page.id]));
    await expect(valueOf(loaded, butt!, sprint)).toEqual([current.page.id]);
    // What is done stays where it was done.
    await expect(valueOf(loaded, prune!, sprint)).toEqual([last.page.id]);
    const said = await body().findByText("2 Tasks are in “Sprint 14 Dec to 27 Dec” now.");
    await waitFor(() => expect(said).toBeVisible());
  },
});

/** Once nothing is left behind, those of the current one can go on in the next. */
export const ToTheNextOne = meta.story({
  ...inSprints(undefined, {
    held: rows.filter(({ values }) => (values[sprint.id] as string[])?.[0] !== last.page.id),
  }),
  play: async ({ canvas, userEvent }) => {
    await openMenu(canvas, userEvent);
    await expect(
      await body().findByRole("menuitem", { name: "Move 2 open Tasks to the next sprint" }),
    ).toBeVisible();
  },
});

const openPanel = async (canvas: Canvas, userEvent: Pick<typeof user, "click">) => {
  await openMenu(canvas, userEvent);
  await userEvent.click(await body().findByRole("menuitem", { name: "Add sprints" }));
  return within(await body().findByRole("dialog", { name: "Add sprints" }));
};

/** It says when the first sprint is before anything is made. */
export const SettingThemUp = meta.story({
  ...inSprints(undefined, { sprints: false }),
  play: async ({ canvas, userEvent }) => {
    const panel = await openPanel(canvas, userEvent);
    await expect(panel.getByRole("button", { name: "Length: 2 weeks" })).toBeVisible();
    await expect(panel.getByText(/^The first one goes from/)).toHaveTextContent(
      "The first one goes from 14 Dec to 27 Dec.",
    );
    await userEvent.click(panel.getByRole("button", { name: "Starts on: Monday" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Wednesday" }));
    await expect(panel.getByText(/^The first one goes from/)).toHaveTextContent(
      "The first one goes from 9 Dec to 22 Dec.",
    );
  },
});

export const SettingThemUpOnAPhone = meta.story({
  ...inSprints(undefined, { sprints: false }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await expect(
      (await openPanel(canvas, userEvent)).getByRole("button", { name: "Add sprints" }),
    ).toBeVisible();
  },
});

/** The Database is there, and the View of the current sprint opens. */
export const JustAdded = meta.story({
  ...inSprints(undefined, { sprints: false }),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await openPanel(canvas, userEvent);
    await userEvent.click(panel.getByRole("button", { name: "Add sprints" }));
    await expect(
      await canvas.findByRole("tab", { name: "Current sprint", selected: true }),
    ).toBeVisible();
    const said = await body().findByText("Sprints are set up in “Sprints”.");
    await waitFor(() => expect(said).toBeVisible());
    await expect(known(loaded).setup.properties.at(-1)).toMatchObject({ name: "Sprint" });
  },
});

/** Any link to a Database with a Date can count as one to sprints. */
export const InItsPanel = meta.story({
  ...inSprints(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Sprint");
    const are = await panel.findByRole("switch", { name: "Its rows are sprints" });
    await expect(are).toBeChecked();
    await expect(panel.getByRole("button", { name: "Sprints by: Days" })).toBeVisible();
    await userEvent.click(are);
    await waitFor(() => expect(are).not.toBeChecked());
    await expect(known(loaded).setup.properties.at(-1)!.sprints).toBeUndefined();
    await userEvent.click(are);
    await waitFor(() => expect(are).toBeChecked());
  },
});

export const InGerman = meta.story({
  ...inSprints(undefined, { sprints: false }),
  globals: { language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Mehr für die Ansicht Jobs" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Sprints hinzufügen" }));
    const panel = within(await body().findByRole("dialog", { name: "Sprints hinzufügen" }));
    await expect(panel.getByRole("button", { name: "Länge: 2 Wochen" })).toBeVisible();
  },
});

export const MenuInGerman = meta.story({
  ...inSprints(),
  globals: { language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Mehr für die Ansicht Jobs" }));
    const move = await body().findByRole("menuitem", {
      name: "2 offene Aufgaben in den aktuellen Sprint verschieben",
    });
    await waitFor(() => expect(move).toBeVisible());
  },
});
