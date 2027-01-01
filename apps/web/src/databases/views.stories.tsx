import type { ConditionGroup, View, ViewCondition } from "@loom/contract";
import { viewsOf } from "@loom/databases";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within } from "storybook/test";
import {
  body,
  dragging,
  hasMadeRoom,
  pointer,
  editColumn,
  gardenJobs,
  known,
  movesRefused,
  nameIn,
  names,
  phone,
  rowTitles,
  table,
  titleIn,
  value,
  valueOf,
  newPage,
  closeOpen,
} from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import {
  databasePage,
  idOf,
  jobs,
  optionIn,
  picked,
  plans,
  sixtyRows,
  tenRows,
  tenTasks,
  type SampleRow,
  type SampleView,
} from "./database-samples.ts";
import { samplePage } from "../pages/page-samples.ts";
import { databaseQuery } from "./database-query.ts";

// The Views of a Database: going from one to another, what each asks for and shows,
// and the rows in the order they are given by hand.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const properties = [picked.state, jobs.who, jobs.due, picked.size, jobs.hours];
const rows: SampleRow[] = tenRows.map(({ page, values }, index) => ({
  page,
  values: { ...values, ...tenTasks[index]!.values },
}));

const small = optionIn(picked.size, "Small").id;
const isOpen: ViewCondition = { property: picked.state.id, test: "not", value: "done" };
const isSmall: ViewCondition = { property: picked.size.id, test: "is", value: small };
const byDue = { property: jobs.due.id, down: false };
const three: SampleView[] = [
  { name: "All jobs" },
  { name: "Still to do", filters: [isOpen], sorts: [byDue] },
  { name: "Small ones", filters: [isSmall] },
];
/** The jobs in the garden in these Views, the first of which shows. */
const inViews = (
  views: readonly SampleView[] = three,
  more: Parameters<typeof gardenJobs>[0] = {},
) => gardenJobs({ rows, properties, views, ...more });

const viewNow = (loaded: Loaded, name: string): View =>
  viewsOf(known(loaded).setup).find((each) => each.name === name)!;
const viewNames = (loaded: Loaded) => viewsOf(known(loaded).setup).map(({ name }) => name);
/** What another window did to the Views. */
const changeViews = ({ queryClient }: Loaded, next: (views: View[]) => View[]) =>
  (queryClient as QueryClient).setQueryData(
    databaseQuery(databasePage.id).queryKey,
    (now) => now && { ...now, setup: { ...now.setup, views: next(now.setup.views) } },
  );
const pill = (canvas: Canvas, name: string) => canvas.findByRole("tab", { name });
const more = (canvas: Canvas, name: string) =>
  canvas.findByRole("button", { name: `More for the View ${name}` });
const item = (name: string | RegExp) => body().findByRole("menuitem", { name });
const panelOf = async (canvas: Canvas, userEvent: UserEvent, name: "Filter" | "Sort") => {
  await userEvent.click(await canvas.findByRole("button", { name: new RegExp(`^${name}`) }));
  const panel = await body().findByRole("dialog", { name });
  await waitFor(() => expect(panel).toBeVisible());
  return within(panel);
};
type UserEvent = Parameters<typeof editColumn>[1] & {
  keyboard: (keys: string) => Promise<unknown>;
};

/** The first one opens first; a press on another shows that. */
export const ThreeViews = meta.story({
  ...inViews(),
  play: async ({ canvas, userEvent }) => {
    await expect(await pill(canvas, "All jobs")).toHaveAttribute("aria-selected", "true");
    await expect(rowTitles(canvas)).toHaveLength(10);
    await userEvent.click(await pill(canvas, "Still to do"));
    await waitFor(async () =>
      expect(await pill(canvas, "Still to do")).toHaveAttribute("aria-selected", "true"),
    );
    // By due day, and the one without any last.
    await expect(rowTitles(canvas)).toEqual([
      "Fix the water butt",
      "Mend the fence",
      "Order seed potatoes",
      "Plan the beds",
      "Lay the new path",
      "Clean out the greenhouse, and wash the panes inside and out",
      "Sow broad beans",
    ]);
    await expect(canvas.getByRole("button", { name: "Filter 1" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Sort 1" })).toBeVisible();
  },
});

/** A chat beside the Database opens and closes with the View that shows still there. */
export const ViewBesideAChat = meta.story({
  ...inViews(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await pill(canvas, "Small ones"));
    const stillShows = async () =>
      expect(await canvas.findByRole("tab", { name: "Small ones", selected: true })).toBeVisible();
    await stillShows();
    await userEvent.click(await canvas.findByRole("button", { name: "Ask Claude" }));
    const panel = await canvas.findByRole("complementary", { name: "Chat" });
    const chat = within(panel);
    // It is as high as the window, and the top bar ends where it starts.
    const { top, left, height } = panel.getBoundingClientRect();
    await expect([top, height]).toEqual([0, window.innerHeight]);
    await expect(canvas.getAllByRole("banner")[0]!.getBoundingClientRect().right).toBe(left);
    await stillShows();
    // The pills keep to their one line, so another View may be in the menu after them.
    for (const name of ["Still to do", "Small ones"]) {
      await userEvent.click(await canvas.findByRole("button", { name: /^\d more$/ }));
      await userEvent.click(await body().findByRole("menuitem", { name }));
      await waitFor(async () =>
        expect(await pill(canvas, name)).toHaveAttribute("aria-selected", "true"),
      );
    }
    await userEvent.click(chat.getByRole("button", { name: "Close the chat" }));
    await waitFor(() => expect(canvas.queryByRole("complementary", { name: "Chat" })).toBeNull());
    await stillShows();
    // The button has the focus back, without a ring: nothing was done with the keyboard.
    const button = canvas.getByRole("button", { name: "Ask Claude" });
    await waitFor(() => expect(button).toHaveFocus());
    await expect(getComputedStyle(button).getPropertyValue("--tw-ring-shadow")).not.toContain(
      "3px",
    );
  },
});

/** → goes to the next one, and Alt+→ puts the one that shows one further on. */
export const ViewsByTheKeyboard = meta.story({
  ...inViews(),
  play: async ({ canvas, userEvent, loaded }) => {
    (await pill(canvas, "All jobs")).focus();
    await userEvent.keyboard("{ArrowRight}");
    await waitFor(async () => expect(await pill(canvas, "Still to do")).toHaveFocus());
    await expect(await pill(canvas, "Still to do")).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}");
    await waitFor(() =>
      expect(viewNames(loaded)).toEqual(["All jobs", "Small ones", "Still to do"]),
    );
    await waitFor(async () => expect(await pill(canvas, "Still to do")).toHaveFocus());
    await expect(await pill(canvas, "Still to do")).toHaveAttribute("aria-selected", "true");
  },
});

const atRest = inViews();
const whileHeld = {
  ...atRest,
  parameters: {
    ...atRest.parameters,
    // What is dragged is faded for as long as it is held.
    a11y: { config: { rules: [{ id: "color-contrast", enabled: false }] } },
  },
};
/** The others make room for a View while it is dragged, and "+" stays beside the last one. */
export const ViewHeldOverAnother = meta.story({
  ...whileHeld,
  play: async ({ canvas }) => {
    const first = (await pill(canvas, "All jobs")).parentElement!;
    const add = await canvas.findByRole("button", { name: "Add a View" });
    const { left } = add.getBoundingClientRect();
    await dragging(await pill(canvas, "Small ones"), first, { x: 3 }).over();
    await hasMadeRoom(first);
    await expect(add.getBoundingClientRect().left).toBe(left);
  },
});

/** The one that shows goes on showing, also when it was the first. */
export const ViewDragged = meta.story({
  ...inViews(),
  play: async ({ canvas, loaded }) => {
    const [first, last] = [await pill(canvas, "All jobs"), await pill(canvas, "Small ones")];
    const drag = dragging(last, first.parentElement!, { x: 3 });
    await drag.over();
    await hasMadeRoom(first.parentElement!);
    drag.drop();
    await waitFor(() =>
      expect(viewNames(loaded)).toEqual(["Small ones", "All jobs", "Still to do"]),
    );
    await expect(await pill(canvas, "All jobs")).toHaveAttribute("aria-selected", "true");
  },
});

/** "+" makes a table or a board with every Property, and goes on to its name. */
export const ViewAdded = meta.story({
  ...inViews(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Add a View" }));
    await userEvent.click(await item("Table"));
    const panel = within(await body().findByRole("dialog", { name: "New View" }));
    const field = panel.getByRole("textbox", { name: "Name" });
    await waitFor(() => expect(field).toHaveFocus());
    await expect(field).toHaveValue("Table");
    await expect(
      canvas.getByRole("tab", { name: "Table", selected: true, hidden: true }),
    ).toBeInTheDocument();
  },
});

/** Its name is typed over the one it came with. */
export const NewViewNamed = meta.story({
  ...inViews(),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Add a View" }));
    await userEvent.click(await item("Table"));
    await waitFor(async () =>
      expect(await body().findByRole("textbox", { name: "Name" })).toHaveFocus(),
    );
    await userEvent.keyboard("Heavy work{Enter}");
    await waitFor(async () => expect(await pill(canvas, "Heavy work")).toHaveFocus());
    await expect(viewNames(loaded).at(-1)).toBe("Heavy work");
  },
});

/** No two Views share a name; the reason stands under it. */
export const ViewNameThatIsTaken = meta.story({
  ...inViews(),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await more(canvas, "All jobs"));
    await userEvent.click(await item("Rename"));
    const field = await body().findByRole("textbox", { name: "Name" });
    await waitFor(() => expect(field).toHaveFocus());
    await userEvent.clear(field);
    await userEvent.type(field, "small ones");
    await expect(
      await body().findByText("There is already a View called “Small ones”."),
    ).toBeVisible();
    await expect(viewNames(loaded)[0]).toBe("All jobs");
  },
});

/** A field that was only open keeps nothing: another window gave the View its name since. */
export const ViewRenamedElsewhere = meta.story({
  ...inViews(),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await more(canvas, "All jobs"));
    await userEvent.click(await item("Rename"));
    const field = await body().findByRole("textbox", { name: "Name" });
    await waitFor(() => expect(field).toHaveFocus());
    const { id } = viewNow(loaded, "All jobs");
    changeViews(loaded, (views) =>
      views.map((view) => (view.id === id ? { ...view, name: "Everything" } : view)),
    );
    await waitFor(() => expect(field).toHaveValue("Everything"));
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(body().queryByRole("dialog")).not.toBeInTheDocument());
    await expect(viewNames(loaded)[0]).toBe("Everything");
    await expect(await pill(canvas, "Everything")).toBeVisible();
  },
});

/** Everything else about a View: its Properties, its name, its place, and Delete. */
export const MenuOfAView = meta.story({
  ...inViews(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await more(canvas, "All jobs"));
    await waitFor(async () => expect(await item("Properties")).toBeVisible());
    for (const name of ["Rename", /^Move right/, "Delete this View"]) {
      await expect(await item(name)).toBeVisible();
    }
    await expect(await item(/^Move left/)).toHaveTextContent("It is the first one.");
  },
});

/** The last one can't be deleted, and says why. */
export const LastView = meta.story({
  ...inViews([{ name: "All jobs" }]),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await more(canvas, "All jobs"));
    const remove = await item(/^Delete this View/);
    await waitFor(() => expect(remove).toBeVisible());
    await expect(remove).toHaveAttribute("aria-disabled", "true");
    await expect(remove).toHaveTextContent("A Database keeps at least one View.");
  },
});

/** Another one shows in its place, and a line offers Undo. */
export const ViewDeleted = meta.story({
  ...inViews(),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await pill(canvas, "Still to do"));
    await userEvent.click(await more(canvas, "Still to do"));
    await userEvent.click(await item("Delete this View"));
    const said = await body().findByText("Still to do is deleted.");
    await waitFor(() => expect(said).toBeVisible());
    await expect(body().getByRole("button", { name: "Undo" })).toBeVisible();
    await expect(viewNames(loaded)).toEqual(["All jobs", "Small ones"]);
    await expect(await pill(canvas, "All jobs")).toHaveAttribute("aria-selected", "true");
    await waitFor(async () => expect(await pill(canvas, "All jobs")).toHaveFocus());
  },
});

/** Two conditions, of which all must be true or any. */
export const FilterWithTwoConditions = meta.story({
  ...inViews([{ name: "Small and open", filters: [isOpen, isSmall] }]),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await expect(rowTitles(canvas)).toEqual(["Order seed potatoes"]);
    const panel = await panelOf(canvas, userEvent, "Filter");
    await expect(panel.getByRole("button", { name: "How many must be true: all" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "What State must be: is not" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Which State: any under Done" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Which Size: Small" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Close Filter" })).toBeVisible();
  },
});

const soonOrNoDay: ConditionGroup = {
  match: "any",
  filters: [
    { property: jobs.due.id, test: "next-7-days" },
    { property: jobs.due.id, test: "empty" },
  ],
};

/** Conditions that count as one line stand a step further in, with an "all" or "any" of their own. */
export const FilterWithAGroup = meta.story({
  ...inViews([{ name: "Soon or whenever", filters: [isOpen, soonOrNoDay] }]),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await expect(rowTitles(canvas)).toEqual([
      "Mend the fence",
      "Order seed potatoes",
      "Clean out the greenhouse, and wash the panes inside and out",
      "Sow broad beans",
    ]);
    const panel = await panelOf(canvas, userEvent, "Filter");
    await expect(panel.getByRole("button", { name: "How many must be true: all" })).toBeVisible();
    await expect(
      panel.getByRole("button", { name: "How many of the group must be true: any" }),
    ).toBeVisible();
    const group = within(panel.getByRole("list", { name: "Condition group" }));
    await expect(group.getAllByRole("listitem")).toHaveLength(2);
  },
});

/** A group starts with one condition, takes more, and goes with its last one or at once. */
export const AGroupIsMade = meta.story({
  ...inViews([{ name: "Open", filters: [isOpen] }]),
  play: async ({ canvas, userEvent, loaded }) => {
    await table(canvas);
    const panel = await panelOf(canvas, userEvent, "Filter");
    const press = async (name: string) =>
      userEvent.click(await panel.findByRole("button", { name }));
    const asked = () => viewNow(loaded, "Open").filters;
    const noDay = { property: jobs.due.id, test: "empty" };
    await press("Add a condition group");
    await userEvent.click(await item("Size"));
    await waitFor(() => expect(asked()).toEqual([isOpen, { match: "any", filters: [isSmall] }]));
    await press("Add to the group");
    await userEvent.click(await item("Due"));
    await press("What Due must be: is today");
    await userEvent.click(await item("is empty"));
    await waitFor(() =>
      expect(asked()).toEqual([isOpen, { match: "any", filters: [isSmall, noDay] }]),
    );
    const titles = () => canvas.getAllByRole("rowheader", { hidden: true }).map(titleIn);
    await expect(titles()).toEqual([
      "Order seed potatoes",
      "Clean out the greenhouse, and wash the panes inside and out",
      "Sow broad beans",
    ]);

    await press("How many of the group must be true: any");
    await userEvent.click(await item("all"));
    await waitFor(() => expect(asked()[1]).toMatchObject({ match: "all" }));
    await press("Remove the condition on Size");
    await press("Remove the condition on Due");
    await waitFor(() => expect(asked()).toEqual([isOpen]));

    await press("Add a condition group");
    await userEvent.click(await item("Size"));
    await press("Remove the condition group");
    await waitFor(() => expect(asked()).toEqual([isOpen]));
  },
});

/** One in a group whose Property was deleted is skipped as any is, and the rest of it counts. */
export const FilterWithAGroupOnAPhone = meta.story({
  ...inViews([
    {
      name: "Soon or whenever",
      filters: [
        isOpen,
        {
          ...soonOrNoDay,
          filters: [...soonOrNoDay.filters, { property: jobs.hours.id, test: "today" }],
        },
      ],
    },
  ]),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const panel = await panelOf(canvas, userEvent, "Filter");
    await expect(panel.getByRole("button", { name: "Remove the condition group" })).toBeVisible();
    await expect(panel.getByText("is of another type now, so this is skipped")).toBeVisible();
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
});

/** The titles are asked for words, and so is a Text. A new line waits for them, and shows every row until then. */
export const FilterByWords = meta.story({
  ...inViews([{ name: "All jobs" }]),
  play: async ({ canvas, userEvent, loaded }) => {
    await table(canvas);
    const panel = await panelOf(canvas, userEvent, "Filter");
    await userEvent.click(panel.getByRole("button", { name: "Add a condition" }));
    await userEvent.click(await item("Title"));
    const words = await panel.findByRole("textbox", { name: "Words to look for in Title" });
    await waitFor(() => expect(words).toHaveFocus());
    const titles = () => canvas.getAllByRole("rowheader", { hidden: true });
    await expect(titles()).toHaveLength(10);
    await userEvent.keyboard("FENCE{Enter}");
    await waitFor(() => expect(titles()).toHaveLength(1));
    await expect(titles()[0]).toHaveTextContent("Mend the fence");
    await userEvent.click(panel.getByRole("button", { name: "What Title must be: contains" }));
    await userEvent.click(await item("doesn't contain"));
    await waitFor(() => expect(titles()).toHaveLength(9));
    await expect(viewNow(loaded, "All jobs").filters).toEqual([
      { property: "title", test: "lacks", value: "FENCE" },
    ]);
  },
});

/** The titles' column sorts from its menu, as any other does. */
export const SortedByTitle = meta.story({
  ...inViews([{ name: "All jobs" }]),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await nameIn(canvas, "Title"));
    await userEvent.click(await item("A to Z"));
    await waitFor(() => expect(rowTitles(canvas)).toEqual(rowTitles(canvas).toSorted()));
    await expect(canvas.getByRole("button", { name: "Sort 1" })).toBeVisible();
  },
});

/** Days counted from today, and one that is picked in the panel a row's day is picked in. */
export const FilterByADay = meta.story({
  ...inViews([{ name: "Later", filters: [{ property: jobs.due.id, test: "this-month" }] }]),
  play: async ({ canvas, userEvent, loaded }) => {
    await table(canvas);
    const panel = await panelOf(canvas, userEvent, "Filter");
    await userEvent.click(panel.getByRole("button", { name: "What Due must be: is this month" }));
    await userEvent.click(await item("is after"));
    // The menu gives the focus back as it goes, and would close what opens before that.
    await waitFor(() =>
      expect(body().getByRole("dialog", { name: "Filter" })).toContainElement(
        document.activeElement as HTMLElement,
      ),
    );
    // It starts from today.
    const day = /^The day Due is compared with: /;
    await userEvent.click(await panel.findByRole("button", { name: day }));
    const field = await body().findByRole("textbox", { name: "The day Due is compared with" });
    await waitFor(() => expect(field).toHaveFocus());
    await expect(body().queryByRole("button", { name: "No date" })).toBeNull();
    await userEvent.keyboard("1 Jan 2027{Enter}");
    await waitFor(() =>
      expect(canvas.getAllByRole("rowheader", { hidden: true }).map(titleIn)).toEqual([
        "Lay the new path",
        "Plan the beds",
      ]),
    );
    await expect(viewNow(loaded, "Later").filters).toEqual([
      { property: jobs.due.id, test: "after", value: "2027-01-01" },
    ]);
    await expect(
      panel.getByRole("button", { name: "The day Due is compared with: 1 Jan 2027" }),
    ).toBeVisible();
  },
});

const find = (canvas: Canvas) => canvas.findByRole("button", { name: "Find rows" });

/** The rows are narrowed down to those with the words, for whoever looks alone. Esc has all of them back. */
export const FindingRows = meta.story({
  ...inViews([{ name: "All jobs" }]),
  play: async ({ canvas, userEvent, loaded }) => {
    await table(canvas);
    const before = viewNow(loaded, "All jobs");
    await userEvent.click(await find(canvas));
    const field = canvas.getByRole("textbox", { name: "Find rows" });
    await expect(field).toHaveFocus();
    await expect(rowTitles(canvas)).toHaveLength(10);
    await userEvent.keyboard("FENCE");
    await waitFor(() => expect(rowTitles(canvas)).toEqual(["Mend the fence"]));
    await expect(canvas.getByText("1 row")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(rowTitles(canvas)).toHaveLength(10));
    await expect(await find(canvas)).toHaveFocus();
    // A value that shows counts as the title does.
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("small");
    await waitFor(() => expect(rowTitles(canvas).length).toBeLessThan(10));
    await expect(viewNow(loaded, "All jobs")).toEqual(before);
  },
});

/** None of the rows has the words. */
export const NothingFound = meta.story({
  ...inViews([{ name: "All jobs" }]),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await userEvent.click(await find(canvas));
    await userEvent.keyboard("submarine");
    await expect(await canvas.findByText("No row has these words.")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Show all rows again" })).toBeVisible();
  },
});

/** Where the View is narrow, its "…" has it, and the field has a line of its own. */
export const FindingRowsOnAPhone = meta.story({
  ...inViews([{ name: "All jobs" }]),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await more(canvas, "All jobs"));
    await userEvent.click(await item("Find rows"));
    await expect(canvas.getByRole("textbox", { name: "Find rows" })).toHaveFocus();
    await userEvent.keyboard("fence");
    await expect(await canvas.findByRole("link", { name: /Mend the fence/ })).toBeVisible();
    await waitFor(() => expect(canvas.queryByText(/Sharpen the shears/)).toBeNull());
    await userEvent.click(canvas.getByRole("button", { name: "Show all rows again" }));
    await expect(await canvas.findByText(/Sharpen the shears/)).toBeVisible();
    await expect(await more(canvas, "All jobs")).toHaveFocus();
    await userEvent.click(await more(canvas, "All jobs"));
    await userEvent.click(await item("Find rows"));
    await userEvent.keyboard("fence");
    await waitFor(() => expect(canvas.queryByText(/Sharpen the shears/)).toBeNull());
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
});

/** Each change counts at once: another condition, "any", another test, and one that goes. */
export const FilterChanged = meta.story({
  ...inViews(),
  play: async ({ canvas, userEvent, loaded }) => {
    const titles = () => canvas.getAllByRole("rowheader", { hidden: true }).map(titleIn);
    const panel = await panelOf(canvas, userEvent, "Filter");
    const add = async (name: string) => {
      await userEvent.click(panel.getByRole("button", { name: "Add a condition" }));
      await userEvent.click(await item(name));
    };
    await add("Due");
    await userEvent.click(await panel.findByRole("button", { name: "What Due must be: is today" }));
    await userEvent.click(await item("is in the next 7 days"));
    await waitFor(() =>
      expect(titles()).toEqual(["Mend the fence", "Order seed potatoes", "Sharpen the shears"]),
    );
    await add("Size");
    await userEvent.click(await panel.findByRole("button", { name: "Which Size: Small" }));
    await userEvent.click(await item("A weekend"));
    await waitFor(() => expect(titles()).toEqual(["Mend the fence"]));
    await userEvent.click(panel.getByRole("button", { name: "How many must be true: all" }));
    await userEvent.click(await item("any"));
    await waitFor(() => expect(titles()).toHaveLength(4));
    await userEvent.click(panel.getByRole("button", { name: "Remove the condition on Due" }));
    await expect(panel.getByRole("button", { name: "Remove the condition on Size" })).toHaveFocus();
    await waitFor(() => expect(titles()).toEqual(["Mend the fence", "Lay the new path"]));
    await waitFor(() => expect(viewNow(loaded, "All jobs").filters).toHaveLength(1));
  },
});

/** The rows are there, but none of them fits. */
export const NoRowFits = meta.story({
  ...inViews([
    {
      name: "Forgotten",
      filters: [{ property: picked.state.id, test: "is", value: "doing" }, isSmall],
    },
  ]),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("No row fits this filter.")).toBeVisible();
    await expect(canvas.queryByText("No rows yet.")).not.toBeInTheDocument();
    await expect(canvas.getByRole("button", { name: "New row" })).toBeVisible();
  },
});

/** A condition on a Property that was deleted is named and skipped; the others count. */
export const ConditionOnADeletedProperty = meta.story({
  ...inViews(
    [
      {
        name: "Small and dry",
        filters: [{ property: jobs.weather.id, test: "ticked" }, isSmall],
        sorts: [{ property: jobs.weather.id, down: false }],
      },
    ],
    { properties: [...properties, { ...jobs.weather, deleted: true }] },
  ),
  play: async ({ canvas, userEvent, loaded }) => {
    await table(canvas);
    await expect(rowTitles(canvas)).toEqual(["Order seed potatoes", "Turn the compost"]);
    const panel = await panelOf(canvas, userEvent, "Filter");
    await expect(panel.getByText("Needs dry weather")).toBeVisible();
    await expect(panel.getByText("was deleted, so this is skipped")).toBeVisible();
    await expect(
      panel.getByRole("button", { name: "Remove what asks for Needs dry weather" }),
    ).toBeVisible();
    // It stays in the View, and counts again once its Property is back.
    await expect(viewNow(loaded, "Small and dry").filters).toHaveLength(2);
  },
});

/** So is one on a value that was deleted, or that its Property's type can't be asked any more. */
export const ConditionsOnWhatChanged = meta.story({
  ...inViews(
    [
      {
        name: "Small and soon",
        filters: [isSmall, { property: jobs.hours.id, test: "today" }],
      },
    ],
    {
      properties: properties.map((property) =>
        property.id === picked.size.id
          ? {
              ...property,
              options: property.options!.map((each) => ({ ...each, deleted: each.id === small })),
            }
          : property,
      ),
    },
  ),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const panel = await panelOf(canvas, userEvent, "Filter");
    await expect(
      panel.getByText("asks for “Small”, which was deleted, so it is skipped"),
    ).toBeVisible();
    await expect(panel.getByText("is of another type now, so this is skipped")).toBeVisible();
  },
});

/** By one Property, then by another where that says the same. */
export const Sorted = meta.story({
  ...inViews([
    {
      name: "By state",
      sorts: [
        { property: picked.state.id, down: false },
        { property: jobs.due.id, down: true },
      ],
    },
  ]),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await expect(rowTitles(canvas).slice(0, 4)).toEqual([
      "Lay the new path",
      "Plan the beds",
      "Fix the water butt",
      "Clean out the greenhouse, and wash the panes inside and out",
    ]);
    const panel = await panelOf(canvas, userEvent, "Sort");
    await expect(
      panel.getByRole("button", { name: "How State sorts: In its own order" }),
    ).toBeVisible();
    await expect(panel.getByRole("button", { name: "How Due sorts: Latest first" })).toBeVisible();
    await expect(panel.getByText("Remove the sorting to put rows in order by hand.")).toBeVisible();
  },
});

/** Without a sorting the order is the one by hand, and the panel says so. */
export const SortingAdded = meta.story({
  ...inViews(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await panelOf(canvas, userEvent, "Sort");
    await expect(panel.getByText("Rows are in the order you gave them.")).toBeVisible();
    await userEvent.click(panel.getByRole("button", { name: "Sort by" }));
    await userEvent.click(await item("Hours"));
    await userEvent.click(
      await panel.findByRole("button", { name: "How Hours sorts: Smallest first" }),
    );
    await userEvent.click(await item("Largest first"));
    await waitFor(() =>
      expect(viewNow(loaded, "All jobs").sorts).toEqual([{ property: jobs.hours.id, down: true }]),
    );
    await userEvent.click(panel.getByRole("button", { name: "Close Sort" }));
    await waitFor(() => expect(body().queryByRole("dialog")).not.toBeInTheDocument());
    await expect(rowTitles(canvas)[0]).toBe("Lay the new path");
    await waitFor(() => expect(canvas.getByRole("button", { name: "Sort 1" })).toHaveFocus());
  },
});

/** Which Properties a View shows, in which order, and those it doesn't. */
export const PropertiesOfAView = meta.story({
  ...inViews([{ name: "All jobs", shown: [picked.state.id, jobs.due.id, jobs.who.id] }]),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await more(canvas, "All jobs"));
    await userEvent.click(await item("Properties"));
    const panel = within(await body().findByRole("dialog", { name: "Properties" }));
    const list = (name: string) =>
      within(panel.getByRole("list", { name }))
        .getAllByRole("listitem")
        .map((each: HTMLElement) => each.textContent);
    await expect(list("In this View")).toEqual(["State", "Due", "Who"]);
    await expect(list("Not in this View")).toEqual(["Hours", "Size"]);
    panel.getByRole("button", { name: "Who" }).focus();
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    await waitFor(() => expect(list("In this View")).toEqual(["State", "Who", "Due"]));
    await waitFor(() => expect(panel.getByRole("button", { name: "Who" })).toHaveFocus());
    await userEvent.click(panel.getByRole("switch", { name: "Show Size" }));
    await waitFor(() => expect(list("In this View")).toEqual(["State", "Who", "Due", "Size"]));
    await waitFor(() => expect(panel.getByRole("switch", { name: "Show Size" })).toHaveFocus());
    await expect(viewNow(loaded, "All jobs").shown).toHaveLength(4);
  },
});

/** A press on one leads on to its setup, and back to where it stood in the list. */
export const FromTheListToAProperty = meta.story({
  ...inViews(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await more(canvas, "All jobs"));
    await userEvent.click(await item("Properties"));
    const list = within(await body().findByRole("dialog", { name: "Properties" }));
    await userEvent.click(list.getByRole("button", { name: "Who" }));
    const setup = within(await body().findByRole("dialog", { name: "Property" }));
    await waitFor(() => expect(setup.getByRole("textbox", { name: "Name" })).toHaveFocus());
    await userEvent.click(setup.getByRole("button", { name: "Properties" }));
    await waitFor(async () =>
      expect(await body().findByRole("button", { name: "Who" })).toHaveFocus(),
    );
  },
});

/** What a column's name leads to: its Property, sorting, its place and its width. */
export const MenuOfAColumn = meta.story({
  ...inViews(),
  play: async ({ canvas, userEvent, loaded }) => {
    await table(canvas);
    await userEvent.click(await nameIn(canvas, "Due"));
    for (const name of ["Edit", "Latest first", "Width", "Hide in this View"]) {
      await waitFor(async () => expect(await item(name)).toBeVisible());
    }
    await userEvent.click(await item("Latest first"));
    await waitFor(() =>
      expect(viewNow(loaded, "All jobs").sorts).toEqual([{ property: jobs.due.id, down: true }]),
    );
    await userEvent.click(await nameIn(canvas, "Due"));
    await waitFor(async () =>
      expect(within(await item(/^Latest first/)).getByLabelText("Now")).toBeVisible(),
    );
  },
});

/** Alt+← moves a column, "Hide in this View" takes one away, and the next one has the focus. */
export const ColumnsChanged = meta.story({
  ...inViews(),
  play: async ({ canvas, userEvent, loaded }) => {
    await table(canvas);
    (await nameIn(canvas, "Due")).focus();
    await userEvent.keyboard("{Alt>}{ArrowLeft}{/Alt}");
    const shown = () =>
      viewNow(loaded, "All jobs").shown.map(
        (id) => properties.find((property) => property.id === id)!.name,
      );
    await waitFor(() => expect(shown()).toEqual(["State", "Due", "Who", "Size", "Hours"]));
    await waitFor(async () => expect(await nameIn(canvas, "Due")).toHaveFocus());
    await userEvent.click(await nameIn(canvas, "Size"));
    await userEvent.click(await item("Hide in this View"));
    await waitFor(() => expect(shown()).toEqual(["State", "Due", "Who", "Hours"]));
    await waitFor(async () => expect(await nameIn(canvas, "Hours")).toHaveFocus());
  },
});

/** The other columns make room for a dragged one, with all that is in them. */
export const ColumnDragged = meta.story({
  ...inViews(),
  play: async ({ canvas }) => {
    await table(canvas);
    const [hours, who] = [await nameIn(canvas, "Hours"), await nameIn(canvas, "Who")];
    await expect(hours).toHaveAttribute("data-drag-source");
    const drag = dragging(hours, who.parentElement!, { x: 3 });
    await drag.over();
    await hasMadeRoom(who.parentElement!);
    await hasMadeRoom((await value(canvas, "Who of Mend the fence")).closest("td")!);
    drag.drop();
    await waitFor(async () =>
      expect(
        within(await names(canvas))
          .getAllByRole("button")
          .map((each: HTMLElement) => each.textContent),
      ).toEqual(["Title", "State", "Hours", "Who", "Due", "Size", ""]),
    );
  },
});

/** Columns are as wide as the View says, whatever is in them, and the names go along. */
export const WidthsOfItsOwn = meta.story({
  ...inViews([
    { name: "All jobs", widths: { title: 304, [jobs.who.id]: 80, [picked.size.id]: 240 } },
  ]),
  play: async ({ canvas, userEvent, loaded }) => {
    const cells = within(await table(canvas)).getAllByRole("columnheader");
    const widths = () =>
      cells.map((each: HTMLElement) => Math.round(each.getBoundingClientRect().width));
    await waitFor(() => expect([widths()[0], widths()[2], widths()[4]]).toEqual([304, 80, 240]));
    const who = await nameIn(canvas, "Who");
    await expect(Math.round(who.parentElement!.getBoundingClientRect().width)).toBe(80);
    await userEvent.click(who);
    (await item("Width")).focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(await item("Medium"));
    await waitFor(() => expect(widths()[2]).toBe(176));
    await expect(viewNow(loaded, "All jobs").widths[jobs.who.id]).toBe(176);
  },
});

/** A row whose words are longer than any column. */
const longRow: SampleRow = {
  page: samplePage(
    idOf("ba", 77),
    "Find out why the pump in the lower greenhouse stops whenever the one by the gate starts",
    -1,
    { parentId: databasePage.id, icon: "🪵" },
  ),
  values: {
    [jobs.who.id]: "Kim and Robin, and whoever of the neighbours has an hour on Saturday",
    [jobs.hours.id]: 3,
    [jobs.due.id]: "2027-01-05",
    [picked.needs.id]: picked.needs.options!.slice(0, 4).map(({ id }) => id),
    [picked.shop.id]: "https://garden.example/pumps/for-greenhouses/with-a-switch-of-their-own",
    [picked.plans.id]: Object.values(plans).map(({ id }) => id),
  },
};

/** Long words go on in a next line, where their column is set to that, and what is short stays beside the first. */
export const WrappedText = meta.story({
  ...gardenJobs({
    others: Object.values(plans),
    rows: [longRow, ...tenRows],
    properties: [jobs.who, jobs.hours, picked.needs, picked.shop, picked.plans],
    views: [
      {
        name: "All jobs",
        widths: { title: 240, [picked.needs.id]: 170 },
        wrapped: [jobs.who.id, picked.needs.id, picked.shop.id, picked.plans.id],
      },
    ],
  }),
  play: async ({ canvas, userEvent, loaded }) => {
    const row = await canvas.findByRole("row", { name: /^Find out why/ });
    const title = within(row).getByRole("link", { name: /^Find out why/ });
    const words = within(title).getByText(/^Find out why/);
    await expect(words.scrollWidth).toBeGreaterThan(words.clientWidth);
    await userEvent.click(await nameIn(canvas, "Title"));
    await userEvent.click(await item("Wrap text"));
    await waitFor(() => expect(words.scrollWidth).toBeLessThanOrEqual(words.clientWidth));
    await expect(viewNow(loaded, "All jobs").wrapped).toContain("title");
    const who = within(row).getByRole("button", { name: /^Who/ });
    await expect(who.getBoundingClientRect().height).toBeGreaterThan(40);
    // As wide as on one line.
    await expect(who.getBoundingClientRect().width).toBeGreaterThan(200);
    // A row of short words is as high as it was.
    const short = await canvas.findByRole("row", { name: /^Mend the fence/ });
    await expect(Math.round(short.getBoundingClientRect().height)).toBe(38);
    await userEvent.click(await nameIn(canvas, "Hours"));
    await item("Width");
    await expect(body().queryByRole("menuitem", { name: "Wrap text" })).toBeNull();
    await userEvent.keyboard("{Escape}");
  },
});

/** The line shows where a row goes while it is dragged. */
export const RowHeldOverAnother = meta.story({
  ...whileHeld,
  play: async ({ canvas }) => {
    await table(canvas);
    const row = (name: string) => canvas.getByRole("rowheader", { name }).closest("tr")!;
    await dragging(row("Turn the compost"), row("Mend the fence"), { y: 3 }).over();
    await hasMadeRoom(row("Mend the fence"));
  },
});

/** Dropped, it stands there in the one order every View without a sorting has. */
export const RowDragged = meta.story({
  ...inViews(),
  play: async ({ canvas }) => {
    await table(canvas);
    const row = (name: string) => canvas.getByRole("rowheader", { name }).closest("tr")!;
    const drag = dragging(row("Turn the compost"), row("Mend the fence"), { y: 3 });
    await drag.over();
    await hasMadeRoom(row("Mend the fence"));
    drag.drop();
    await waitFor(() =>
      expect(rowTitles(canvas).slice(0, 3)).toEqual([
        "Prune the apple trees",
        "Turn the compost",
        "Mend the fence",
      ]),
    );
  },
});

/** Alt+↓ and "…" do the same, and the focus goes along. */
export const RowMovedByTheKeyboard = meta.story({
  ...inViews(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    canvas.getByRole("link", { name: "Prune the apple trees" }).focus();
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await waitFor(() => expect(rowTitles(canvas)[1]).toBe("Prune the apple trees"));
    await waitFor(() =>
      expect(canvas.getByRole("link", { name: "Prune the apple trees" })).toHaveFocus(),
    );
    await userEvent.click(canvas.getByRole("button", { name: "More for Prune the apple trees" }));
    await userEvent.click(await item(/^Move up/));
    await waitFor(() => expect(rowTitles(canvas)[0]).toBe("Prune the apple trees"));
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: "More for Prune the apple trees" })).toHaveFocus(),
    );
  },
});

/** A place the server refuses is taken back, and the focus stays at the row. */
export const RowMoveRefused = meta.story({
  ...inViews(),
  play: async ({ canvas, userEvent, loaded }) => {
    await table(canvas);
    const before = rowTitles(canvas);
    const refuse = movesRefused(loaded, { waits: true });
    const title = canvas.getByRole("link", { name: "Prune the apple trees" });
    title.focus();
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await waitFor(() => expect(rowTitles(canvas)[1]).toBe("Prune the apple trees"));
    refuse();
    await waitFor(() => expect(body().getByText("Couldn't move the Page")).toBeVisible());
    await waitFor(() => expect(rowTitles(canvas)).toEqual(before));
    await expect(title).toHaveFocus();
  },
});

/** Whoever is at another row by then finds that one where it was, too. */
export const RowMoveRefusedFromAnotherRow = meta.story({
  ...inViews(),
  play: async ({ canvas, loaded }) => {
    await table(canvas);
    const before = rowTitles(canvas);
    const refuse = movesRefused(loaded, { waits: true });
    const row = (name: string) => canvas.getByRole("rowheader", { name }).closest("tr")!;
    const drag = dragging(row("Turn the compost"), row("Mend the fence"), { y: 3 });
    await drag.over();
    await hasMadeRoom(row("Mend the fence"));
    drag.drop();
    await waitFor(() => expect(rowTitles(canvas)[1]).toBe("Turn the compost"));
    canvas.getByRole("link", { name: "Turn the compost" }).focus();
    canvas.getByRole("link", { name: "Mend the fence" }).focus();
    refuse();
    await waitFor(() => expect(body().getByText("Couldn't move the Page")).toBeVisible());
    await waitFor(() => expect(rowTitles(canvas)).toEqual(before));
  },
});

/** The last place among those that show is before the ones "Show more" has: it stays in sight. */
export const RowMovedToTheLastThatShows = meta.story({
  ...gardenJobs({ rows: sixtyRows, properties: [jobs.who, jobs.hours] }),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    canvas.getByRole("link", { name: "Bed 49" }).focus();
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await waitFor(() => expect(rowTitles(canvas).slice(48)).toEqual(["Bed 50", "Bed 49"]));
    await waitFor(() => expect(canvas.getByRole("link", { name: "Bed 49" })).toHaveFocus());
    await userEvent.click(canvas.getByRole("button", { name: "More for Bed 49" }));
    await expect(await item(/^Move down/)).toHaveTextContent("It is the last one that shows.");
  },
});

const middle = (element: Element) => {
  const { left, width, top, height } = element.getBoundingClientRect();
  return { clientX: left + width / 2, clientY: top + height / 2 };
};

/** Under the pointer a row has six dots at its left. They stand beside the table, and so does the pointer that drags them. */
export const RowDraggedByItsDots = meta.story({
  ...inViews(three),
  play: async ({ canvas }) => {
    await canvas.findByRole("table");
    const row = (name: string) => canvas.getByRole("row", { name: new RegExp(`^${name}`) });
    const mended = row("Mend the fence");
    pointer("pointermove", mended.querySelector("th")!, middle(mended));
    const found = () => canvas.getByRole("main").querySelector("[data-row-handle] > *");
    await waitFor(() => expect(found()).toBeInTheDocument());
    const dots = found()!;
    const start = middle(dots);
    await expect(start.clientX).toBeLessThan(mended.getBoundingClientRect().left);
    await expect(Math.abs(start.clientY - middle(mended).clientY)).toBeLessThan(2);
    pointer("pointerdown", dots, start);
    const { top } = row("Prune the apple trees").getBoundingClientRect();
    const to = { ...start, clientY: top + 4 };
    pointer("pointermove", canvas.getByRole("main"), to);
    await hasMadeRoom(row("Prune the apple trees"));
    pointer("pointerup", canvas.getByRole("main"), to);
    await waitFor(() => expect(rowTitles(canvas)[0]).toBe("Mend the fence"));
  },
});

/** `Esc` lets go of it: nothing has moved. */
export const RowLetGo = meta.story({
  ...inViews(three),
  play: async ({ canvas, userEvent }) => {
    await canvas.findByRole("table");
    const before = rowTitles(canvas);
    const row = (name: string) => canvas.getByRole("row", { name: new RegExp(`^${name}`) });
    const drag = dragging(row("Turn the compost"), row("Mend the fence"), { y: 3 });
    await drag.over();
    await expect(document.querySelector("[data-slot=lifted]")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    drag.drop();
    await waitFor(() =>
      expect(document.querySelector("[data-slot=lifted]")).not.toBeInTheDocument(),
    );
    await expect(row("Turn the compost")).not.toHaveClass("opacity-50");
    await waitFor(() => expect(getComputedStyle(row("Mend the fence")).transform).toBe("none"));
    await expect(rowTitles(canvas)).toEqual(before);
  },
});

/** A sorted View has no place to put a row by hand; its "…" says why. */
export const RowInASortedView = meta.story({
  ...inViews([{ name: "By day", sorts: [byDue] }]),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "More for Mend the fence" }));
    const up = await item(/^Move up/);
    await waitFor(() => expect(up).toBeVisible());
    await expect(up).toHaveTextContent("This View is sorted.");
    const row = canvas.getByRole("row", { name: /^Mend the fence/ });
    await expect(row.querySelector("[data-drag-source]")).not.toBeInTheDocument();
  },
});

/** A row that doesn't fit any more stays while the person is at it, and goes once they are at another. */
export const RowThatStoppedFitting = meta.story({
  ...inViews(three.slice(1, 2)),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await value(canvas, "State of Mend the fence"));
    await userEvent.click(await body().findByRole("option", { name: "Done" }));
    await expect(await value(canvas, "State of Mend the fence")).toHaveTextContent("Done");
    await waitFor(() =>
      expect(valueOf(loaded, rows[1]!, picked.state)).toBe(optionIn(picked.state, "Done").id),
    );
    await expect(rowTitles(canvas)[1]).toBe("Mend the fence");
  },
});

/** The same, once the person is at another row. */
export const RowLeft = meta.story({
  ...inViews(three.slice(1, 2)),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await value(canvas, "State of Mend the fence"));
    await userEvent.click(await body().findByRole("option", { name: "Done" }));
    await expect(await value(canvas, "State of Mend the fence")).toHaveTextContent("Done");
    await userEvent.click(await value(canvas, "Who of Plan the beds"));
    await waitFor(() => expect(rowTitles(canvas)).not.toContain("Mend the fence"));
    // The press landed where it was aimed, though the row over it went.
    await expect(
      await canvas.findByRole("textbox", { name: "Who of Plan the beds" }),
    ).toHaveFocus();
  },
});

/** A new row gets what the filter asks for by one exact value, and stays on top while it is filled in. */
export const NewRowThatFits = meta.story({
  ...inViews([{ name: "Small ones", filters: [isSmall], sorts: [byDue] }]),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "New row" }));
    const page = within(await newPage(canvas));
    await userEvent.keyboard("Mow the lawn");
    await waitFor(() => expect(rowTitles(canvas)[0]).toBe("Mow the lawn"));
    await expect(await page.findByRole("button", { name: /^Size of/ })).toHaveTextContent("Small");
    await closeOpen(canvas);
    await waitFor(() => expect(canvas.getByRole("link", { name: "Mow the lawn" })).toHaveFocus());
    await expect(rowTitles(canvas)[0]).toBe("Mow the lawn");
    await userEvent.click(canvas.getByRole("button", { name: /^Sort/ }));
    // Without a day they are the last ones.
    await waitFor(() =>
      expect(canvas.getAllByRole("rowheader", { hidden: true }).at(-1)).toHaveTextContent(
        "Mow the lawn",
      ),
    );
    await userEvent.keyboard("{Escape}");
  },
});

/** A chat about the Database opens beside the View that shows, and goes again. */
export const WithAChatBeside = meta.story({
  ...inViews(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await pill(canvas, "Still to do"));
    const ask = canvas.getByRole("button", { name: "Ask Claude" });
    const isShown = async () =>
      expect(await pill(canvas, "Still to do")).toHaveAttribute("aria-selected", "true");
    await waitFor(isShown);
    await userEvent.click(ask);
    await expect(await canvas.findByRole("complementary", { name: "Chat" })).toBeVisible();
    await isShown();
    await userEvent.click(ask);
    await waitFor(() => expect(canvas.queryByRole("complementary")).not.toBeInTheDocument());
    await isShown();
    await userEvent.click(ask);
    await expect(await canvas.findByRole("complementary", { name: "Chat" })).toBeVisible();
  },
});

/** The bar goes on in a second line, and each row has its "…". */
export const ViewsOnAPhone = meta.story({
  ...inViews(),
  globals: phone,
  play: async ({ canvas }) => {
    await expect(await pill(canvas, "All jobs")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Filter" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "More for Mend the fence" })).toBeVisible();
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
});

/** The panel is a sheet at the bottom edge, with a Close. */
export const FilterOnAPhone = meta.story({
  ...inViews([{ name: "Small and open", filters: [isOpen, isSmall] }]),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const panel = await panelOf(canvas, userEvent, "Filter");
    const sheet = await body().findByRole("dialog", { name: "Filter" });
    await waitFor(() =>
      expect(window.innerHeight - sheet.getBoundingClientRect().bottom).toBeLessThan(10),
    );
    await expect(panel.getByRole("button", { name: "Close Filter" })).toBeVisible();
  },
});

/** Under a thumb arrows put the Properties in order, and each leads to its setup. */
export const PropertiesOnAPhone = meta.story({
  ...inViews(),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await more(canvas, "All jobs"));
    await userEvent.click(await item("Properties"));
    const panel = within(await body().findByRole("dialog", { name: "Properties" }));
    await userEvent.click(panel.getByRole("button", { name: "Move State down" }));
    await waitFor(() => expect(panel.getAllByRole("listitem")[0]).toHaveTextContent("Who"));
  },
});

/** With no Property yet, the rows' titles are all there is to set up: their name. */
export const PropertiesOfAnEmptyOne = meta.story({
  ...gardenJobs({ rows: [], properties: [] }),
  play: async ({ canvas, userEvent }) => {
    await names(canvas);
    await userEvent.click(await more(canvas, "Table"));
    await userEvent.click(await item("Properties"));
    const panel = within(await body().findByRole("dialog", { name: "Properties" }));
    await expect(panel.getByRole("button", { name: "Add a Property" })).toBeVisible();
    await userEvent.click(panel.getByRole("button", { name: "Title" }));
    const setup = within(await body().findByRole("dialog", { name: "Property" }));
    await expect(setup.getByRole("textbox", { name: "Name" })).toHaveValue("Title");
    await userEvent.click(setup.getByRole("button", { name: "Properties" }));
    const list = within(await body().findByRole("dialog", { name: "Properties" }));
    await waitFor(() => expect(list.getByRole("button", { name: "Title" })).toHaveFocus());
  },
});
