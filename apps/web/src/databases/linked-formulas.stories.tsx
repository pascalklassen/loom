import type { Property } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within } from "storybook/test";
import { appAt } from "../../.storybook/app-at.ts";
import {
  body,
  takeSuggested,
  nameIn,
  names,
  phone,
  rowTitles,
  table,
  value,
} from "../../.storybook/database-story.ts";
import { intoTheTrash, seedTypeBefore } from "../../.storybook/database-answers.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { seedSidebar } from "../../.storybook/sidebar-data.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { databaseQuery } from "./database-query.ts";
import { options, property, type SampleRow, type SampleView } from "./database-samples.ts";
import {
  fourSpecs,
  linkedPages,
  manyTasks,
  ofSpecs,
  ofTasks,
  seedSpecs,
  seedTasks,
  sevenTasks,
  specsPage,
  tasksPage,
} from "./linked-samples.ts";

// Formulas that follow links into another Database: Specs, worked out from the Tasks that
// link to them. What they say while those Tasks aren't known yet is here too.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const { finished, hours, notes } = ofSpecs;
const { state, spec, touches } = ofTasks;

/** The app at the Specs. Without `tasks` the server has told only how the Tasks are set up. */
function specs({
  tasks = sevenTasks,
  known = true,
  properties = [finished, hours],
  ofEach,
  views,
  at = specsPage.id,
}: {
  tasks?: readonly SampleRow[];
  known?: boolean;
  properties?: Property[];
  /** The Properties of a Task. */
  ofEach?: Property[];
  views?: readonly SampleView[];
  at?: string;
} = {}) {
  return {
    ...appAt(`/pages/${at}`),
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      const queryClient = loaded.queryClient as QueryClient;
      const undo = seedSidebar(queryClient);
      queryClient.setQueryData(pagesQuery.queryKey, linkedPages(tasks));
      seedTasks(queryClient, known ? tasks : null, ofEach);
      seedSpecs(queryClient, properties, views);
      return undo;
    },
  };
}

const field = () => body().getByRole("textbox", { name: "Formula" });
const says = (words: string | RegExp) =>
  waitFor(() => expect(field()).toHaveAccessibleDescription(words));
const marked = () => field().parentElement!.querySelector("mark")?.textContent;
const suggested = async () => {
  const list = within(await body().findByRole("listbox", { name: "Suggestions" }));
  return list.getAllByRole("option").map((each) => each.textContent);
};
const shows = async (canvas: Canvas, label: string, words: string) =>
  waitFor(async () => expect(await value(canvas, label)).toHaveTextContent(words));
const isFollowed = (loaded: Loaded, id: string) =>
  ((loaded.queryClient as QueryClient)
    .getQueryCache()
    .find({ queryKey: databaseQuery(id).queryKey })
    ?.getObserversCount() ?? 0) > 0;

/** How much of a Spec is done, from the Tasks that link to it. */
export const FinishedShare = meta.story({
  ...specs(),
  play: async ({ canvas, userEvent }) => {
    await shows(canvas, "Finished of Search in every Page", "50 %");
    await shows(canvas, "Finished of Dark reading", "100 %");
    await shows(canvas, "Finished of Print a Page", "0 %");
    // Without a Task there is no share.
    await shows(canvas, "Finished of Two windows", "#DIV/0!");
    await shows(canvas, "Hours of Search in every Page", "15");
    await userEvent.click(await value(canvas, "Finished of Search in every Page"));
    await expect(field()).toHaveValue('COUNTIF([Tasks].[State],"Done")/COUNTA([Tasks])');
    await says("“Search in every Page” gives 50\u00a0%");
  },
});

/** On the Spec's own page. */
export const OnASpec = meta.story({
  ...specs({ at: fourSpecs[0]!.page.id }),
  play: async ({ canvas }) => shows(canvas, "Finished of Search in every Page", "50 %"),
});

/** On a phone. */
export const OnAPhone = meta.story({
  ...specs(),
  globals: phone,
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("50 %, Hours 15", { exact: false })).toBeVisible();
  },
});

/** After a link come the Properties of the Pages it leads to. */
export const SuggestionsThroughALink = meta.story({
  ...specs(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await value(canvas, "Hours of Dark reading"));
    await userEvent.clear(field());
    await userEvent.type(field(), "SUM([[Tasks].");
    await expect((await suggested()).map((each) => each!.split(" ")[0])).toEqual(
      expect.arrayContaining([expect.stringMatching(/^Hours/), expect.stringMatching(/^State/)]),
    );
  },
});

/** Every row of a Database, whether it links here or not, is found by the Database's name. */
export const EveryRow = meta.story({
  ...specs(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await value(canvas, "Hours of Dark reading"));
    await userEvent.clear(field());
    await userEvent.type(field(), "SUM(ALL(");
    await expect(await suggested()).toHaveLength(2);
    await userEvent.keyboard("ta");
    await waitFor(async () => expect(await suggested()).toHaveLength(1));
    await takeSuggested(userEvent);
    await expect(field()).toHaveValue("SUM(ALL([Tasks])");
    await userEvent.keyboard(".[[Hours])");
    await expect(field()).toHaveValue("SUM(ALL([Tasks]).[Hours])");
    await says(/^“Dark reading” gives \d+$/);
  },
});

/** Two Properties of the Tasks lead here, so there are two names to pick from. */
export const TwoWaysIn = meta.story({
  ...specs({ ofEach: [state, spec, ofTasks.hours, touches] }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await value(canvas, "Hours of Dark reading"));
    await userEvent.clear(field());
    await userEvent.type(field(), "COUNTA([[Tas");
    const [every, ...both] = (await suggested()).toReversed();
    await expect(every).toMatch(/^ALL\(\[Tasks\]\)/);
    both.reverse();
    await expect(both).toHaveLength(2);
    await expect(both[0]).toMatch(/^Tasks, Spec/);
    await expect(both[1]).toMatch(/^Tasks, Touches/);
  },
});

/** What a link leads to is known only once it is limited to one Database. */
export const AMissingLimit = meta.story({
  ...specs({ properties: [finished, hours, notes] }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await value(canvas, "Hours of Dark reading"));
    await userEvent.clear(field());
    // Counting them needs none.
    await userEvent.type(field(), "COUNTA([[Read first])");
    await says("“Dark reading” gives 0");
    await userEvent.clear(field());
    await userEvent.type(field(), "SUM([[Read first].[[Hours])");
    await says(/Read first.*limit/i);
    await expect(body().getByRole("button", { name: "Save" })).toBeDisabled();
  },
});

/** A Formula gives one value, and says how to get one out of a list. */
export const AListIsNotOneValue = meta.story({
  ...specs(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await value(canvas, "Hours of Dark reading"));
    await userEvent.clear(field());
    await userEvent.type(field(), "[[Tasks].[[Hours]");
    await says(/SUM/);
    await expect(marked()).toBeTruthy();
    await expect(body().getByRole("button", { name: "Save" })).toBeDisabled();
  },
});

/** The rows are there before the Tasks are. No number shows that would be wrong. */
export const WhileTheTasksComeIn = meta.story({
  ...specs({
    known: false,
    views: [{ name: "Table", sorts: [{ property: hours.id, down: true }] }],
  }),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await expect(rowTitles(canvas)).toEqual(fourSpecs.map(({ page }) => page.title));
    const waiting = await value(canvas, "Finished of Dark reading");
    await expect(waiting).toHaveTextContent("…");
    await expect(waiting).toHaveAttribute("title", "The Pages it reads are still on their way.");
    await userEvent.click(waiting);
    await says("The Pages it reads are still on their way.");
  },
});

/** A list says it beside each title, as nothing there may be taken for an empty value. */
export const WhileTheTasksComeInOnAPhone = meta.story({
  ...specs({ known: false }),
  globals: phone,
  play: async ({ canvas, loaded }) => {
    await expect(await canvas.findAllByText("Finished …, Hours …")).toHaveLength(4);
    await expect(isFollowed(loaded, tasksPage.id)).toBe(true);
  },
});

/** Once they are, the values stand there, and the rows are sorted by them. */
export const OnceTheyAreThere = WhileTheTasksComeIn.extend({
  play: async ({ canvas, loaded }) => {
    await shows(canvas, "Finished of Dark reading", "…");
    seedTasks(loaded.queryClient as QueryClient, sevenTasks);
    await shows(canvas, "Finished of Dark reading", "100 %");
    await expect(rowTitles(canvas)).toEqual([
      "Search in every Page",
      "Print a Page",
      "Dark reading",
      "Two windows",
    ]);
  },
});

/** Which rows fit isn't known yet, so none show, and it doesn't say that none fit. */
export const AFilterThatWaits = meta.story({
  ...specs({
    known: false,
    views: [{ name: "Begun", filters: [{ property: hours.id, test: "filled" }] }],
  }),
  play: async ({ canvas, loaded }) => {
    await expect(
      await canvas.findByText("Working out which rows fit this filter…"),
    ).toBeInTheDocument();
    await expect(canvas.queryByText("No row fits this filter.")).not.toBeInTheDocument();
    await expect(isFollowed(loaded, tasksPage.id)).toBe(true);
  },
});

/** The same of a figure: it waits, and never says a number that would be wrong. */
export const FiguresThatWait = meta.story({
  ...specs({
    known: false,
    views: [
      {
        name: "Begun",
        layout: "figures",
        totals: [{ property: hours.id, total: "sum" }],
        filters: [{ property: hours.id, test: "filled" }],
      },
    ],
  }),
  play: async ({ canvas }) => {
    const figure = await canvas.findByRole("button", { name: /^… ?Hours$/ });
    await expect(figure).toBeDisabled();
  },
});

/** Nor is there a total that would be wrong, or a group a row may not stand in. */
export const TotalsThatWait = meta.story({
  ...specs({
    known: false,
    views: [{ name: "Table", totals: [{ property: hours.id, total: "sum" }] }],
  }),
  play: async ({ canvas, userEvent }) => {
    const total = await canvas.findByRole("button", { name: /^Total of Hours:/ });
    await expect(total).toHaveTextContent("Sum…");
    await userEvent.click(total);
    await waitFor(async () =>
      expect(await body().findByText("The Pages it reads are still on their way.")).toBeVisible(),
    );
  },
});

/** It is worked out as they come. */
export const TotalsThatWaited = meta.story({
  ...specs({
    known: false,
    views: [{ name: "Table", totals: [{ property: hours.id, total: "sum" }] }],
  }),
  play: async ({ canvas, loaded }) => {
    const total = await canvas.findByRole("button", { name: /^Total of Hours:/ });
    await expect(total).toHaveTextContent("Sum…");
    seedTasks(loaded.queryClient as QueryClient, sevenTasks);
    await waitFor(() => expect(total).toHaveTextContent("Sum26"));
  },
});

const stage = property(44, "Stage", "choice", options(44, ["Drawn", "Built"]));
/** Nor does a board count what it doesn't know. */
export const ABoardThatWaits = meta.story({
  ...specs({
    known: false,
    properties: [stage, hours],
    views: [
      {
        name: "Board",
        layout: "board",
        by: stage.id,
        filters: [{ property: hours.id, test: "filled" }],
      },
    ],
  }),
  play: async ({ canvas }) => {
    const drawn = await canvas.findByRole("region", { name: "Drawn" });
    await canvas.findByText("Working out which rows fit this filter…");
    await expect(drawn).not.toHaveTextContent("0");
  },
});

export const ABoardThatWaitsOnAPhone = ABoardThatWaits.extend({
  globals: phone,
  play: async ({ canvas }) => {
    const pills = within(await canvas.findByRole("group", { name: "Stage" }));
    await expect(pills.getByRole("button", { name: "Drawn" })).toBeVisible();
  },
});

/** Once it is known, the first column with cards shows. */
export const ABoardOnceTheyAreThere = ABoardThatWaitsOnAPhone.extend({
  play: async ({ canvas, loaded }) => {
    const pills = within(await canvas.findByRole("group", { name: "Stage" }));
    await expect(pills.getByRole("button", { name: "Drawn" })).toBeVisible();
    seedTasks(loaded.queryClient as QueryClient, sevenTasks);
    await expect(await pills.findByRole("button", { name: "No Stage 4" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  },
});

/** Only a Database that a Formula reads is followed. */
export const NothingToFollow = meta.story({
  ...specs({ known: false, properties: [notes] }),
  play: async ({ canvas, userEvent, loaded }) => {
    await table(canvas);
    await expect(isFollowed(loaded, tasksPage.id)).toBe(false);
    // A line that is being written reads it at once, and it goes with that line.
    await userEvent.click(await nameIn(canvas, "Add a Property"));
    await userEvent.type(body().getByRole("textbox", { name: "Name" }), "How many");
    await userEvent.click(body().getByRole("button", { name: "Formula" }));
    await userEvent.type(field(), "SUM([[Tasks].[[Hours])");
    await says("The Pages it reads are still on their way.");
    await expect(isFollowed(loaded, tasksPage.id)).toBe(true);
    seedTasks(loaded.queryClient as QueryClient, sevenTasks);
    await says("“Search in every Page” gives 15");
    await userEvent.clear(field());
    await waitFor(() => expect(isFollowed(loaded, tasksPage.id)).toBe(false));
  },
});

/** Over many Tasks, the rows are there first and the numbers right after. */
export const OverManyTasks = meta.story({
  ...specs({ tasks: manyTasks(3000), properties: [hours] }),
  play: async ({ canvas }) => {
    await shows(canvas, "Hours of Search in every Page", "3.000");
  },
});

// ---------------------------------------------------------------- broken from there

/** The Specs' Formulas alone, once the Hours of the Tasks are something else than a Number. */
function withHours(now: Partial<Property>) {
  const other: Property = { ...ofTasks.hours, ...now };
  const properties = [state, spec, other];
  const isText = other.type === "text";
  const rows = isText
    ? sevenTasks.map(({ page, values }): SampleRow => ({
        page,
        values: { ...values, [other.id]: String(values[other.id]) },
      }))
    : sevenTasks;
  const story = specs({ tasks: rows, properties: [hours], ofEach: properties });
  return {
    ...story,
    beforeEach: (context: { loaded: Loaded }) => {
      const undo = story.beforeEach(context);
      const queryClient = context.loaded.queryClient as QueryClient;
      if (other.deleted) intoTheTrash(queryClient, tasksPage.id, ofTasks.hours);
      const all = [
        { id: specsPage.id, name: "Specs", properties: [hours] },
        { id: tasksPage.id, name: "Tasks", properties },
      ];
      seedTypeBefore(queryClient, specsPage.id, all, isText ? ofTasks.hours : null);
      return undo;
    },
  };
}
const openMenu = async (
  canvas: Canvas,
  userEvent: { click: (element: Element) => Promise<void> },
  name: string,
) => {
  await userEvent.click(within(await names(canvas)).getByRole("button", { name }));
  return within(await body().findByRole("menu"));
};

/** A Property of another Database has another type: the reason names both, as each has its Hours. */
export const AnotherTypeElsewhere = meta.story({
  ...withHours({ type: "text" }),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    const menu = await openMenu(canvas, userEvent, "Hours: Hours of Tasks is a Text now.");
    await expect(menu.getAllByRole("menuitem")[0]).toHaveTextContent(
      "Make Hours of Tasks a Number again",
    );
  },
});

export const AnotherTypeElsewhereTakenBack = AnotherTypeElsewhere.extend({
  play: async (context) => {
    await AnotherTypeElsewhere.input.play!(context as never);
    const { canvas, userEvent } = context;
    await userEvent.click(body().getByRole("menuitem", { name: /^Make Hours of Tasks/ }));
    await body().findByText("Changed Hours to Number.");
    await shows(canvas, "Hours of Search in every Page", "15");
    // The person is at the Specs, so that is where Ctrl+Z takes it back.
    await userEvent.keyboard("{Control>}z{/Control}");
    await shows(canvas, "Hours of Search in every Page", "#VALUE!");
  },
});

/** What was deleted there comes back from here. */
export const DeletedElsewhere = meta.story({
  ...withHours({ deleted: true }),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await userEvent.click(await value(canvas, "Hours of Search in every Page"));
    await says("Hours of Tasks was deleted.");
    await expect(body().getByRole("button", { name: "Restore Hours of Tasks" })).toBeEnabled();
  },
});

export const DeletedElsewhereRestored = DeletedElsewhere.extend({
  play: async (context) => {
    await DeletedElsewhere.input.play!(context as never);
    const { canvas, userEvent } = context;
    await userEvent.click(body().getByRole("button", { name: "Restore Hours of Tasks" }));
    await says("“Search in every Page” gives 15");
    await userEvent.click(body().getByRole("button", { name: "Close Formula" }));
    await shows(canvas, "Hours of Search in every Page", "15");
  },
});

/** On a phone a line over the rows says it. */
export const AnotherTypeElsewhereOnAPhone = meta.story({
  ...withHours({ type: "text" }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const lines = within(await canvas.findByRole("list", { name: "Formulas that don't work" }));
    await userEvent.click(
      lines.getByRole("button", { name: "Hours: Hours of Tasks is a Text now." }),
    );
    await says("Hours of Tasks is a Text now.");
    await expect(
      body().getByRole("button", { name: "Make Hours of Tasks a Number again" }),
    ).toBeEnabled();
    await expect(document.documentElement.scrollWidth).toBe(window.innerWidth);
  },
});
