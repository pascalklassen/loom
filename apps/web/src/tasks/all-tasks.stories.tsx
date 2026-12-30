import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import { inTheMorning } from "../../.storybook/clock.ts";
import { body, phone } from "../../.storybook/database-story.ts";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { seedSidebar } from "../../.storybook/sidebar-data.ts";
import { seedToday } from "../databases/database-samples.ts";
import { useShownRows } from "../databases/shown-rows.ts";
import { orpc } from "../rpc/client.ts";
import { garden, seedTasks, someTasks, task, tellTasks, type SampleTask } from "./task-samples.ts";

// "All tasks" in the frame: what isn't done in any Database, by when it is due.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  beforeEach: [
    inTheMorning,
    seeded(seedSidebar),
    () => {
      useShownRows.setState({ most: {} });
    },
  ],
});

/** The page with these Tasks. */
const allTasks = (tasks: readonly SampleTask[]) => ({
  ...appAt("/tasks"),
  beforeEach: seeded((queryClient) => seedTasks(queryClient, tasks)),
});
const clientOf = (loaded: Loaded) => loaded.queryClient as QueryClient;

const page = async (canvas: Canvas) => {
  const main = within(await canvas.findByRole("main"));
  await expect(await main.findByRole("heading", { name: "All tasks", level: 1 })).toBeVisible();
  return main;
};
/** The titles in each group that is there, in order. */
const groups = (main: Canvas) =>
  main.queryAllByRole("list").map((list: HTMLElement) => [
    list.getAttribute("aria-label"),
    ...within(list)
      .getAllByRole("link")
      .map((link: HTMLElement) => link.textContent),
  ]);
const rowOf = (main: Canvas, title: string) =>
  main.getByRole("link", { name: title }).closest("li")!;
const statusOf = (main: Canvas, title: string) =>
  within(rowOf(main, title)).getByRole("button", { name: new RegExp(` of ${title}: `) });
const isStruck = (main: Canvas, title: string) => {
  const words = main.getByText(title);
  return getComputedStyle(words).textDecorationLine === "line-through";
};
/** Gives a Task another status, from its row. */
const give = async (
  main: Canvas,
  userEvent: { click: (at: Element) => Promise<void> },
  title: string,
  status: string,
) => {
  await userEvent.click(statusOf(main, title));
  const panel = within(await body().findByRole("dialog"));
  await userEvent.click(await panel.findByRole("option", { name: status }));
  await waitFor(() => expect(statusOf(main, title)).toHaveTextContent(status));
};

/** By date, then what is in progress, then as the person has them in the tree and in each Database. */
export const EveryGroup = meta.story({
  ...allTasks(someTasks),
  play: async ({ canvas }) => {
    const main = await page(canvas);
    await expect(groups(main)).toEqual([
      [
        "Overdue",
        "Write the release notes",
        "Fix the water butt",
        "Clean out the greenhouse, and wash the panes inside and out",
      ],
      ["Today", "🥔Order seed potatoes", "Mend the fence"],
      ["Next 7 days", "Record a short tour", "Plan the beds"],
      ["Later", "Sharpen the shears", "Lay the new path, from the gate to the shed"],
      ["No date", "Ask three people to try it", "Sow broad beans"],
    ]);
    const tour = within(rowOf(main, "Record a short tour"));
    await expect(tour.getByText("loom-docs")).toBeVisible();
    await expect(tour.getByText("Tomorrow")).toBeVisible();
    await expect(statusOf(main, "Record a short tour")).toHaveTextContent("To do");
    // Nothing to filter, sort or arrange: each row has its status to press, and no more.
    await expect(main.getAllByRole("button")).toHaveLength(someTasks.length);
    const nav = within(canvas.getByRole("navigation", { name: "Sidebar" }));
    const link = nav.getByRole("link", { name: "All tasks" });
    await expect(link).toHaveAttribute("aria-current", "page");
    await expect(link).toHaveTextContent(/^All tasks$/);
  },
});

/** Says what would be here. */
export const NoTasks = meta.story({
  ...allTasks([]),
  play: async ({ canvas }) => {
    const main = await page(canvas);
    await expect(
      main.getByText(/^No open Tasks\. Every row with a Status shows here/),
    ).toBeVisible();
    await expect(groups(main)).toEqual([]);
  },
});

/** Done here: it stays, struck through, until the person goes elsewhere. */
export const JustDone = meta.story({
  ...allTasks(someTasks),
  play: async ({ canvas, userEvent }) => {
    const main = await page(canvas);
    const before = groups(main);
    await give(main, userEvent, "Order seed potatoes", "Done");
    await expect(isStruck(main, "Order seed potatoes")).toBe(true);
    await expect(isStruck(main, "Mend the fence")).toBe(false);
    await expect(groups(main)).toEqual(before);
  },
});

/** Gone once the person has been elsewhere. One that was done by mistake is opened again before. */
export const DoneAndLeft = meta.story({
  ...allTasks(someTasks),
  play: async ({ canvas, userEvent }) => {
    let main = await page(canvas);
    await give(main, userEvent, "Order seed potatoes", "Done");
    await give(main, userEvent, "Mend the fence", "Given up");
    await give(main, userEvent, "Mend the fence", "Under way");
    await expect(isStruck(main, "Mend the fence")).toBe(false);
    const nav = within(canvas.getByRole("navigation", { name: "Sidebar" }));
    await userEvent.click(nav.getByRole("link", { name: "Home" }));
    await expect(
      await canvas.findByRole("heading", { name: "Good morning", level: 1 }),
    ).toBeVisible();
    await userEvent.click(nav.getByRole("link", { name: "All tasks" }));
    main = await page(canvas);
    await waitFor(() => expect(main.queryByText("Order seed potatoes")).not.toBeInTheDocument());
    await expect(isStruck(main, "Mend the fence")).toBe(false);
  },
});

/** Another window or Claude did one, took one away and made one, while the list is open. */
export const ChangedElsewhere = meta.story({
  ...allTasks(someTasks),
  play: async ({ canvas, loaded }) => {
    const main = await page(canvas);
    const [beans, , fence, potatoes] = someTasks;
    tellTasks(
      clientOf(loaded),
      [
        { ...fence, status: "Done" },
        { ...potatoes, due: "2026-12-20" },
      ],
      { gone: [beans.page.id] },
    );
    await waitFor(() => expect(isStruck(main, "Mend the fence")).toBe(true));
    await expect(groups(main).slice(1)).toEqual([
      ["Today", "Mend the fence"],
      ["Next 7 days", "Record a short tour", "🥔Order seed potatoes", "Plan the beds"],
      ["Later", "Sharpen the shears", "Lay the new path, from the gate to the shed"],
      ["No date", "Ask three people to try it"],
    ]);
  },
});

/** One that was begun goes on top of its day, but not from under the pointer. */
export const Begun = meta.story({
  ...allTasks(someTasks),
  play: async ({ canvas, userEvent }) => {
    const main = await page(canvas);
    const long = "Clean out the greenhouse, and wash the panes inside and out";
    const inFront = () => groups(main)[0]!.slice(2);
    await give(main, userEvent, long, "Under way");
    await expect(inFront()).toEqual(["Fix the water butt", long]);
    await userEvent.click(main.getByRole("heading", { name: "All tasks" }));
    await waitFor(() => expect(inFront()).toEqual([long, "Fix the water butt"]));
  },
});

/** The server refused it, so the Task is as it was, and the person is told. */
export const NotKept = meta.story({
  ...allTasks(someTasks),
  play: async ({ canvas, loaded, userEvent }) => {
    clientOf(loaded).setMutationDefaults(orpc.database.setValues.mutationKey(), {
      mutationFn: () => Promise.reject(new Error("The disk is full")),
    });
    const main = await page(canvas);
    await userEvent.click(statusOf(main, "Mend the fence"));
    const panel = within(await body().findByRole("dialog"));
    await userEvent.click(await panel.findByRole("option", { name: "Done" }));
    await expect(
      await body().findByText("Couldn't change State of “Mend the fence”"),
    ).toBeInTheDocument();
    await waitFor(() => expect(statusOf(main, "Mend the fence")).toHaveTextContent("Not started"));
    await expect(isStruck(main, "Mend the fence")).toBe(false);
  },
});

/** No Date of its Database is marked, so all of its Tasks stand under No date. */
export const WithoutADueDate = meta.story({
  ...allTasks([
    task(1, "Sow broad beans", garden, null),
    task(2, "Mend the fence", garden, null, { status: "Under way" }),
    task(3, "Prune the apple trees", garden, null),
  ]),
  play: async ({ canvas }) => {
    await expect(groups(await page(canvas))).toEqual([
      ["No date", "Mend the fence", "Sow broad beans", "Prune the apple trees"],
    ]);
  },
});

/** The list was left open over midnight: today's are late, and tomorrow's are today's. */
export const AfterMidnight = meta.story({
  ...allTasks(someTasks),
  play: async ({ canvas, loaded }) => {
    const main = await page(canvas);
    seedToday(clientOf(loaded), "2026-12-16");
    await waitFor(() =>
      expect(groups(main).slice(0, 3)).toEqual([
        [
          "Overdue",
          "Write the release notes",
          "Fix the water butt",
          "Clean out the greenhouse, and wash the panes inside and out",
          "🥔Order seed potatoes",
          "Mend the fence",
        ],
        ["Today", "Record a short tour"],
        ["Next 7 days", "Plan the beds", "Sharpen the shears"],
      ]),
    );
  },
});

/** Fifty of a group at first. */
export const MoreThanShow = meta.story({
  ...allTasks(
    Array.from({ length: 70 }, (_, index) => task(index + 1, `Bed ${index + 1}`, garden, null)),
  ),
  play: async ({ canvas, userEvent }) => {
    const main = await page(canvas);
    await expect(main.getAllByRole("link")).toHaveLength(50);
    await userEvent.click(main.getByRole("button", { name: "Show 20 more of No date" }));
    await expect(main.getAllByRole("link")).toHaveLength(70);
    await expect(main.getByRole("link", { name: "Bed 51" })).toHaveFocus();
  },
});

/** The Project and the date go under the title. */
export const OnAPhone = meta.story({
  ...allTasks(someTasks),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const main = await page(canvas);
    await expect(groups(main)).toHaveLength(5);
    await give(main, userEvent, "Mend the fence", "Done");
    await expect(isStruck(main, "Mend the fence")).toBe(true);
  },
});

/** The names of the groups and the days are German, and what the person wrote stays as it is. */
export const InGerman = meta.story({
  ...allTasks(someTasks),
  globals: { language: "de-DE" },
  play: async ({ canvas }) => {
    const main = within(await canvas.findByRole("main"));
    await expect(await main.findByRole("heading", { name: "Alle Aufgaben" })).toBeVisible();
    await expect(groups(main).map((group: string[]) => group[0])).toEqual([
      "Überfällig",
      "Heute",
      "Nächste 7 Tage",
      "Später",
      "Kein Datum",
    ]);
    const tour = within(rowOf(main, "Record a short tour"));
    await expect(tour.getByText("Morgen")).toBeVisible();
  },
});
