import type { Property, View } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { settling } from "@loom/ui/lib/motion";
import { expect, waitFor, within } from "storybook/test";
import {
  body,
  dragging,
  gardenJobs,
  known,
  phone,
  value,
  valueOf,
  newPage,
  closeOpen,
} from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { orpc } from "../rpc/client.ts";
import { databaseQuery, withDelta } from "./database-query.ts";
import {
  databasePage,
  jobs,
  optionIn,
  picked,
  sixtyRows,
  tenRows,
  tenTasks,
  type SampleRow,
  type SampleView,
} from "./database-samples.ts";

// A View as a board: a column for each status or choice, and its rows as cards that go
// from one to the next.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const { state, size } = picked;
const properties = [state, jobs.who, jobs.due, size, jobs.hours];
const rows: SampleRow[] = tenRows.map(({ page, values }, index) => ({
  page,
  values: { ...values, ...tenTasks[index]!.values },
}));
const fence = rows[1]!;
const idOf = (of: Property, name: string) => optionIn(of, name).id;
const byState: SampleView = { name: "Board", layout: "board", by: state.id };
const bySize: SampleView = { name: "By size", layout: "board", by: size.id };
const byDue = { property: jobs.due.id, down: false };

/** The jobs in the garden on a board. */
const onBoard = (view: SampleView = byState, more: Parameters<typeof gardenJobs>[0] = {}) =>
  gardenJobs({ rows, properties, views: [view, { name: "Table" }], ...more });

const viewNow = (loaded: Loaded): View => known(loaded).setup.views[0]!;
const column = (canvas: Canvas, name: string) => canvas.findByRole("region", { name });
/** The titles of a column's cards, from the top. */
const cardsIn = (canvas: Canvas, name: string) =>
  within(canvas.getByRole("list", { name }))
    .queryAllByRole("link")
    .map((each: HTMLElement) => each.querySelector("span")!.textContent);
const cardOf = (canvas: Canvas, name: string) =>
  canvas.getByRole("link", { name: new RegExp(`^${name}`) }).closest("li")!;
const item = (name: string | RegExp) => body().findByRole("menuitem", { name });

/** A column for each status, part by part, and the cards say what else the View shows. */
export const Board = meta.story({
  ...onBoard(),
  play: async ({ canvas }) => {
    const names = within(await column(canvas, "Board"))
      .getAllByRole("region")
      .map((each: HTMLElement) => each.getAttribute("aria-label"));
    await expect(names).toEqual([
      "Not started",
      "Waiting for parts",
      "Under way",
      "Done",
      "Given up",
    ]);
    await expect(cardsIn(canvas, "Under way")).toEqual(["Mend the fence"]);
    await expect(cardOf(canvas, "Mend the fence")).toHaveTextContent(
      "Mend the fenceKim, Today, A weekend, Hours 6",
    );
  },
});

/** Folded down to its name and count, in the View itself, so on every device. */
export const FoldedColumn = meta.story({
  ...onBoard({ ...byState, folded: [idOf(state, "Given up")] }),
  play: async ({ canvas, userEvent, loaded }) => {
    const givenUp = await canvas.findByRole("button", { name: "Given up 1 row" });
    await expect(givenUp).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(canvas.getByRole("button", { name: "Fold Done" }));
    const done = await canvas.findByRole("button", { name: "Done 2 rows" });
    await waitFor(() => expect(done).toHaveFocus());
    await expect(viewNow(loaded).folded).toEqual([idOf(state, "Given up"), idOf(state, "Done")]);
    await expect(canvas.queryByRole("region", { name: "Done" })).not.toBeInTheDocument();
  },
});

/** And open again. */
export const ColumnUnfolded = meta.story({
  ...onBoard({ ...byState, folded: [idOf(state, "Done")] }),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Done 2 rows" }));
    await expect(cardsIn(canvas, "Done")).toEqual(["Prune the apple trees", "Turn the compost"]);
    await waitFor(() => expect(canvas.getByRole("button", { name: "Fold Done" })).toHaveFocus());
    await expect(viewNow(loaded).folded).toEqual([]);
  },
});

const doneIsFolded = onBoard({ ...byState, folded: [idOf(state, "Done")] });
/** It grows to its width, and the ones beside it make way. */
export const AColumnMovesAsItUnfolds = meta.story({
  ...doneIsFolded,
  parameters: { ...doneIsFolded.parameters, moves: true },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Done 2 rows" }));
    const done = (await canvas.findByRole("region", { name: "Done" })).parentElement!;
    await expect(done.getAnimations()).toHaveLength(1);
    await settling(document.body);
    await expect(done.getBoundingClientRect().width).toBeGreaterThan(200);
  },
});

const atRest = onBoard();
/** The column that would take it is filled, and a line shows the place among its cards. */
export const DragUnderWay = meta.story({
  ...atRest,
  parameters: {
    ...atRest.parameters,
    // What is dragged is faded for as long as it is held.
    a11y: { config: { rules: [{ id: "color-contrast", enabled: false }] } },
  },
  play: async ({ canvas }) => {
    await column(canvas, "Not started");
    const drag = dragging(cardOf(canvas, "Mend the fence"), cardOf(canvas, "Lay the new path"), {
      y: 3,
    });
    await drag.over();
    await waitFor(() =>
      expect(
        cardOf(canvas, "Lay the new path").querySelector("[data-slot=landing]"),
      ).toBeInTheDocument(),
    );
    await expect(await column(canvas, "Not started")).toHaveClass("bg-chosen");
    await expect(await column(canvas, "Under way")).not.toHaveClass("bg-chosen");
  },
});

/** Dropped in another column, a card has that one's value and the place the line showed. */
export const CardDropped = meta.story({
  ...onBoard(),
  play: async ({ canvas, loaded }) => {
    await column(canvas, "Not started");
    const drag = dragging(cardOf(canvas, "Mend the fence"), cardOf(canvas, "Lay the new path"), {
      y: 3,
    });
    await drag.over();
    drag.drop();
    await waitFor(() =>
      expect(cardsIn(canvas, "Not started")).toEqual([
        "Clean out the greenhouse, and wash the panes inside and out",
        "Mend the fence",
        "Lay the new path",
        "Fix the water butt",
        "Plan the beds",
        "Sow broad beans",
      ]),
    );
    await expect(cardsIn(canvas, "Under way")).toEqual([]);
    await waitFor(() => expect(valueOf(loaded, fence, state)).toBe(idOf(state, "Not started")));
  },
});

/** Within its column a card gets another place in the one order by hand. */
export const CardDroppedInItsColumn = meta.story({
  ...onBoard(),
  play: async ({ canvas, loaded }) => {
    const notStarted = await column(canvas, "Not started");
    const { height } = notStarted.getBoundingClientRect();
    const drag = dragging(cardOf(canvas, "Lay the new path"), notStarted, { y: height - 2 });
    await drag.over();
    drag.drop();
    await waitFor(() => expect(cardsIn(canvas, "Not started").at(-1)).toBe("Lay the new path"));
    await expect(valueOf(loaded, rows[6]!, state)).toBe(idOf(state, "Not started"));
  },
});

/** A short column takes a card also beside a longer one's end, where it is only empty. */
export const DroppedUnderAShortColumn = meta.story({
  ...onBoard(),
  play: async ({ canvas }) => {
    const { left, width } = (await column(canvas, "Done")).getBoundingClientRect();
    const { bottom } = (await column(canvas, "Not started")).getBoundingClientRect();
    const under = document.elementFromPoint(left + width / 2, bottom - 4)!;
    const drag = dragging(cardOf(canvas, "Mend the fence"), under, {
      y: bottom - 4 - under.getBoundingClientRect().top,
    });
    await drag.over();
    drag.drop();
    await waitFor(() => expect(cardsIn(canvas, "Done").at(-1)).toBe("Mend the fence"));
  },
});

/** Where the View is sorted a card goes from column to column, and its place follows. */
export const DragInASortedView = meta.story({
  ...onBoard({ ...byState, sorts: [byDue] }),
  play: async ({ canvas }) => {
    const notStarted = await column(canvas, "Not started");
    const drag = dragging(cardOf(canvas, "Mend the fence"), notStarted, { y: 60 });
    await drag.over();
    await waitFor(() => expect(notStarted).toHaveClass("bg-chosen"));
    await expect(notStarted.querySelector("[data-slot=landing]")).not.toBeInTheDocument();
    drag.drop();
    await waitFor(() =>
      expect(cardsIn(canvas, "Not started").slice(0, 3)).toEqual([
        "Fix the water butt",
        "Mend the fence",
        "Plan the beds",
      ]),
    );
  },
});

/** A folded column takes a card too, and stays folded. */
export const DroppedOnAFoldedColumn = meta.story({
  ...onBoard({ ...byState, folded: [idOf(state, "Done")] }),
  play: async ({ canvas, loaded }) => {
    const done = await canvas.findByRole("button", { name: "Done 2 rows" });
    const drag = dragging(cardOf(canvas, "Mend the fence"), done, { y: 20 });
    await drag.over();
    await waitFor(() => expect(done).toHaveClass("bg-chosen"));
    drag.drop();
    await canvas.findByRole("button", { name: "Done 3 rows" });
    await expect(viewNow(loaded).folded).toEqual([idOf(state, "Done")]);
    await waitFor(() => expect(valueOf(loaded, fence, state)).toBe(idOf(state, "Done")));
  },
});

/** A drop that is refused goes back whole: the card's value and its place. */
export const DropRefused = meta.story({
  ...onBoard(),
  play: async ({ canvas, loaded }) => {
    const queryClient = loaded.queryClient as QueryClient;
    queryClient.setMutationDefaults(orpc.database.setValues.mutationKey(), {
      mutationFn: async () => Promise.reject(new Error("There's no such row anymore.")),
    });
    const notStarted = await column(canvas, "Not started");
    const before = cardsIn(canvas, "Not started");
    const card = cardOf(canvas, "Plan the beds");
    const drag = dragging(card, cardOf(canvas, "Prune the apple trees"), { y: 3 });
    await drag.over();
    drag.drop();
    const trouble = await body().findByText("Couldn't change State of “Plan the beds”");
    await waitFor(() => expect(trouble).toBeVisible());
    await waitFor(() => expect(cardsIn(canvas, "Not started")).toEqual(before));
    await expect(notStarted).not.toHaveClass("bg-chosen");
  },
});

/** Another window moves the card that is dragged here: it is still held, and goes where it is dropped. */
export const MovedElsewhereWhileDragged = meta.story({
  ...onBoard(),
  play: async ({ canvas, loaded }) => {
    const done = await column(canvas, "Done");
    const drag = dragging(cardOf(canvas, "Mend the fence"), done, { y: 50 });
    await drag.over();
    await waitFor(() => expect(done).toHaveClass("bg-chosen"));
    const values = { ...fence.values, [state.id]: idOf(state, "Waiting for parts") };
    (loaded.queryClient as QueryClient).setQueryData(
      databaseQuery(databasePage.id).queryKey,
      (now) => now && withDelta(now, { rows: [{ page: fence.page.id, values }] }),
    );
    await waitFor(() => expect(cardsIn(canvas, "Waiting for parts")).toContain("Mend the fence"));
    await expect(cardOf(canvas, "Mend the fence")).toHaveClass("opacity-50");
    drag.drop();
    await waitFor(() => expect(cardsIn(canvas, "Done")).toContain("Mend the fence"));
    await waitFor(() => expect(cardOf(canvas, "Mend the fence")).not.toHaveClass("opacity-50"));
  },
});

/** One that doesn't fit the filter any more stays in sight until the person is at something else. */
export const DroppedWhereItDoesNotFit = meta.story({
  ...onBoard({ ...byState, filters: [{ property: state.id, test: "not", value: "done" }] }),
  play: async ({ canvas, userEvent }) => {
    const done = await column(canvas, "Done");
    await expect(cardsIn(canvas, "Done")).toEqual([]);
    const drag = dragging(cardOf(canvas, "Mend the fence"), done, { y: 50 });
    await drag.over();
    drag.drop();
    await waitFor(() => expect(cardsIn(canvas, "Done")).toEqual(["Mend the fence"]));
    await userEvent.click(canvas.getByRole("button", { name: "More for the View Board" }));
    await waitFor(() => expect(cardsIn(canvas, "Done")).toEqual([]));
  },
});

/** `Alt` with an arrow moves a card within its column and to the next one, and the focus goes along. */
export const CardByTheKeyboard = meta.story({
  ...onBoard(),
  play: async ({ canvas, userEvent, loaded }) => {
    await column(canvas, "Not started");
    const link = (name: string) => canvas.getByRole("link", { name: new RegExp(`^${name}`) });
    link("Fix the water butt").focus();
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    await waitFor(() => expect(cardsIn(canvas, "Not started")[1]).toBe("Fix the water butt"));
    await waitFor(() => expect(link("Fix the water butt")).toHaveFocus());
    await userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}");
    await waitFor(() =>
      expect(cardsIn(canvas, "Waiting for parts")).toEqual([
        "Order seed potatoes",
        "Fix the water butt",
      ]),
    );
    await waitFor(() => expect(link("Fix the water butt")).toHaveFocus());
    await expect(valueOf(loaded, rows[7]!, state)).toBe(idOf(state, "Waiting for parts"));
    // There is none before the first one.
    await userEvent.keyboard("{Alt>}{ArrowLeft}{ArrowLeft}{ArrowLeft}{/Alt}");
    await waitFor(() => expect(cardsIn(canvas, "Not started")).toContain("Fix the water butt"));
    await waitFor(() => expect(link("Fix the water butt")).toHaveFocus());
  },
});

/** A card's "…" has the columns it can go to, and its place among the cards. */
export const MenuOfACard = meta.story({
  ...onBoard(),
  play: async ({ canvas, userEvent }) => {
    await column(canvas, "Not started");
    await userEvent.click(canvas.getByRole("button", { name: "More for Mend the fence" }));
    await expect(await item(/^Move up/)).toHaveTextContent("It is the first one.");
    (await item(/^Change State/)).focus();
    await userEvent.keyboard("{ArrowRight}");
    await waitFor(async () => expect(await item("Waiting for parts")).toBeVisible());
    await expect(await item(/^Under way/)).toContainElement(await body().findByLabelText("Now"));
  },
});

/** The same, picked: the card moves and has the focus there. */
export const CardMovedFromItsMenu = meta.story({
  ...onBoard(),
  play: async ({ canvas, userEvent }) => {
    await column(canvas, "Not started");
    await userEvent.click(canvas.getByRole("button", { name: "More for Mend the fence" }));
    (await item(/^Change State/)).focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(await item("Done"));
    await waitFor(() => expect(cardsIn(canvas, "Done")).toContain("Mend the fence"));
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: "More for Mend the fence" })).toHaveFocus(),
    );
  },
});

/** Rows without a value have a column of their own, first, for as long as there are any. */
export const CardsWithoutAValue = meta.story({
  ...onBoard(bySize),
  play: async ({ canvas, userEvent, loaded }) => {
    await column(canvas, "No Size");
    await expect(cardsIn(canvas, "No Size")).toEqual([
      "Sharpen the shears",
      "Fix the water butt",
      "Plan the beds",
      "Sow broad beans",
    ]);
    // Out of its value again, by the menu.
    await userEvent.click(canvas.getByRole("button", { name: "More for Turn the compost" }));
    (await item(/^Change Size/)).focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(await item("No Size"));
    await waitFor(() => expect(cardsIn(canvas, "No Size")).toHaveLength(5));
    await waitFor(() => expect(valueOf(loaded, rows[4]!, size)).toBeUndefined());
  },
});

/** Without any, that column isn't there. */
export const EveryCardHasAValue = meta.story({
  ...onBoard(bySize, { rows: rows.filter(({ values }) => values[size.id]) }),
  play: async ({ canvas }) => {
    await column(canvas, "Small");
    await expect(canvas.queryByRole("region", { name: "No Size" })).not.toBeInTheDocument();
  },
});

const beds: SampleRow[] = sixtyRows.slice(0, 28).map(({ page, values }, index) => ({
  page,
  values: { ...values, [state.id]: idOf(state, index % 9 === 0 ? "Under way" : "Not started") },
}));

/** Ten cards show, and the count says how many there are. */
export const LongColumn = meta.story({
  ...onBoard(byState, { rows: beds }),
  play: async ({ canvas }) => {
    const notStarted = within(await column(canvas, "Not started"));
    await expect(cardsIn(canvas, "Not started")).toHaveLength(10);
    await expect(notStarted.getByText("24")).toBeVisible();
    const more = notStarted.getByRole("button", { name: "Show 10 more in Not started" });
    more.scrollIntoView({ block: "end" });
    await expect(more).toBeVisible();
    // The Page scrolls, never the window around it.
    const { scrollHeight, clientHeight } = document.documentElement;
    await expect(scrollHeight).toBe(clientHeight);
  },
});

/** Ten more each time, and the button keeps the focus until all of them show. */
export const MoreCards = meta.story({
  ...onBoard(byState, { rows: beds }),
  play: async ({ canvas, userEvent }) => {
    const notStarted = within(await column(canvas, "Not started"));
    await userEvent.click(notStarted.getByRole("button", { name: "Show 10 more in Not started" }));
    await expect(cardsIn(canvas, "Not started")).toHaveLength(20);
    await expect(notStarted.getByRole("button", { name: /^Show 4 more/ })).toHaveFocus();
  },
});

/** New in a column opens a card that stands there, with the caret in its title. */
export const NewCard = meta.story({
  ...onBoard(),
  play: async ({ canvas, userEvent }) => {
    await column(canvas, "Under way");
    await userEvent.click(canvas.getByRole("button", { name: "New in Under way" }));
    await newPage(canvas);
    await expect(cardsIn(canvas, "Under way")).toEqual(["Untitled", "Mend the fence"]);
  },
});

/** Closed as it was, it goes again; once it has a title it stays in that column. */
export const NewCardKept = meta.story({
  ...onBoard(),
  play: async ({ canvas, userEvent, loaded }) => {
    await column(canvas, "Under way");
    const add = canvas.getByRole("button", { name: "New in Under way" });
    await userEvent.click(add);
    await newPage(canvas);
    await closeOpen(canvas);
    await waitFor(() => expect(add).toHaveFocus());
    await expect(cardsIn(canvas, "Under way")).toEqual(["Mend the fence"]);
    await userEvent.click(add);
    await newPage(canvas);
    await userEvent.keyboard("Oil the gate");
    await waitFor(() =>
      expect(cardsIn(canvas, "Under way")).toEqual(["Oil the gate", "Mend the fence"]),
    );
    await closeOpen(canvas);
    await waitFor(() => expect(canvas.getByRole("link", { name: "Oil the gate" })).toHaveFocus());
    const held = known(loaded).rows.at(-1)!.values;
    await expect(held[state.id]).toBe(idOf(state, "Under way"));
  },
});

/** The bar's New starts a Task in the first column under To do, and folds that open. */
export const NewFromTheBar = meta.story({
  ...onBoard({ ...byState, folded: [idOf(state, "Not started")] }),
  play: async ({ canvas, userEvent, loaded }) => {
    await canvas.findByRole("button", { name: "Not started 5 rows" });
    await userEvent.click(canvas.getByRole("button", { name: "New row" }));
    await newPage(canvas);
    await expect(cardsIn(canvas, "Not started")).toContain("Untitled");
    await expect(viewNow(loaded).folded).toEqual([]);
  },
});

/** Without a Status or a Choice there are no columns: it offers to add one. */
export const WithoutColumns = meta.story({
  ...onBoard({ name: "Board", layout: "board" }, { properties: [jobs.who, jobs.due] }),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("A board needs a Status or a Choice for its columns."),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Add a Status" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Add a Choice" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "New row" })).not.toBeInTheDocument();
  },
});

/** A Status has its three columns at once, and every row stands in the first. */
export const StatusAdded = meta.story({
  ...onBoard({ name: "Board", layout: "board" }, { properties: [jobs.who, jobs.due] }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Add a Status" }));
    await column(canvas, "In progress");
    await expect(cardsIn(canvas, "To do")).toHaveLength(10);
    await expect(cardsIn(canvas, "Done")).toEqual([]);
  },
});

/** A Choice has no values yet, so it goes on to them. */
export const ChoiceAdded = meta.story({
  ...onBoard({ name: "Board", layout: "board" }, { properties: [jobs.who, jobs.due] }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Add a Choice" }));
    const panel = within(await body().findByRole("dialog", { name: "Property" }));
    await userEvent.type(await panel.findByRole("textbox", { name: "New value" }), "North{Enter}");
    await waitFor(() =>
      expect(canvas.getByRole("region", { name: "North", hidden: true })).toBeInTheDocument(),
    );
    await expect(canvas.getByRole("region", { name: "No Choice", hidden: true })).toBeVisible();
  },
});

/** The Property its columns came from was deleted: it says so, has it back, or takes another one. */
export const ColumnsDeleted = meta.story({
  ...onBoard(bySize, {
    properties: [state, jobs.who, jobs.due, { ...size, deleted: true }, jobs.hours],
  }),
  play: async ({ canvas, loaded }) => {
    await expect(
      await canvas.findByText("This board took its columns from Size, which was deleted."),
    ).toBeVisible();
    // Nothing was picked for it: the View still names Size.
    await expect(viewNow(loaded).by).toBe(size.id);
    await expect(canvas.getByRole("button", { name: "Restore Size" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Use State" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Add a Status" })).not.toBeInTheDocument();
  },
});

/** Out of the Trash again, its values are the columns they were, with the same cards. */
export const ColumnsRestored = meta.story({
  ...onBoard(bySize),
  play: async ({ canvas, userEvent, loaded }) => {
    await column(canvas, "Half a day");
    const before = cardsIn(canvas, "Half a day");
    await expect(before.length).toBeGreaterThan(0);
    await userEvent.click(canvas.getByRole("button", { name: "More for the View By size" }));
    await userEvent.click(await item("Properties"));
    const list = within(await body().findByRole("dialog", { name: "Properties" }));
    await userEvent.click(list.getByRole("button", { name: "Size" }));
    const panel = within(await body().findByRole("dialog", { name: "Property" }));
    await userEvent.click(panel.getByRole("button", { name: "Delete" }));
    await body().findByRole("dialog", { name: "Properties" });
    await userEvent.keyboard("{Escape}");
    await userEvent.click(await canvas.findByRole("button", { name: "Restore Size" }));
    await column(canvas, "Half a day");
    await expect(cardsIn(canvas, "Half a day")).toEqual(before);
    await expect(viewNow(loaded).by).toBe(size.id);
  },
});

/** Another one, picked. */
export const OtherColumnsPicked = meta.story({
  ...onBoard(bySize, {
    properties: [state, jobs.who, jobs.due, { ...size, deleted: true }, jobs.hours],
  }),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Use State" }));
    await column(canvas, "Under way");
    await waitFor(() => expect(viewNow(loaded).by).toBe(state.id));
  },
});

/** A View's "…" makes a table a board, with the Status for its columns. */
export const TableMadeABoard = meta.story({
  ...gardenJobs({ rows, properties }),
  play: async ({ canvas, userEvent, loaded }) => {
    const more = () => canvas.findByRole("button", { name: "More for the View Table" });
    await userEvent.click(await more());
    (await item("Layout")).focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(await item("Board"));
    await column(canvas, "Under way");
    await waitFor(() => expect(viewNow(loaded)).toMatchObject({ layout: "board", by: state.id }));
    await userEvent.click(await more());
    (await item("Columns from")).focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(await item("Size"));
    await column(canvas, "Half a day");
  },
});

/** "+" after the Views makes one at once. */
export const BoardAdded = meta.story({
  ...gardenJobs({ rows, properties }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Add a View" }));
    await userEvent.click(await item("Board"));
    const panel = within(await body().findByRole("dialog", { name: "New View" }));
    await expect(panel.getByRole("textbox", { name: "Name" })).toHaveValue("Board");
    await expect(canvas.getByRole("region", { name: "Under way", hidden: true })).toBeVisible();
  },
});

/** The columns are there without a card, and a filter that leaves none says so. */
export const NoCardFits = meta.story({
  ...onBoard(
    { ...byState, filters: [{ property: jobs.who.id, test: "empty" }] },
    {
      rows: rows.slice(0, 4),
    },
  ),
  play: async ({ canvas }) => {
    await column(canvas, "Under way");
    await expect(canvas.getByText("No row fits this filter.")).toBeVisible();
  },
});

/** One column shows, the first with cards; the others are pills on top. */
export const OnAPhone = meta.story({
  ...onBoard(),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const columns = within(await canvas.findByRole("group", { name: "State" }));
    await expect(columns.getAllByRole("button")).toHaveLength(5);
    await expect(columns.getByRole("button", { name: "Not started 5" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(columns.getByRole("button", { name: "Under way 1" }));
    await expect(cardsIn(canvas, "Under way")).toEqual(["Mend the fence"]);
    await expect(await value(canvas, "State of Mend the fence")).toHaveTextContent("Under way");
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
});

/** Tapping a card's status moves it, and the column it left goes on showing. */
export const MovedOnAPhone = meta.story({
  ...onBoard(),
  globals: phone,
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await value(canvas, "State of Fix the water butt"));
    await userEvent.click(await body().findByRole("option", { name: "Under way" }));
    const columns = within(await canvas.findByRole("group", { name: "State" }));
    const underWay = await columns.findByRole("button", { name: "Under way 2" });
    await waitFor(() => expect(underWay).toHaveFocus());
    await expect(cardsIn(canvas, "Not started")).not.toContain("Fix the water butt");
    await expect(valueOf(loaded, rows[7]!, state)).toBe(idOf(state, "Under way"));
  },
});

/** Its last card gone, a column says that it has none. */
export const EmptyColumnOnAPhone = meta.story({
  ...onBoard(),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Under way 1" }));
    await userEvent.click(await value(canvas, "State of Mend the fence"));
    await userEvent.click(await body().findByRole("option", { name: "Done" }));
    await expect(await canvas.findByText("Nothing in Under way.")).toBeVisible();
  },
});

/** New goes into the column that shows. */
export const NewOnAPhone = meta.story({
  ...onBoard(),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Under way 1" }));
    await userEvent.click(canvas.getByRole("button", { name: "New row" }));
    await newPage(canvas);
    await userEvent.keyboard("Oil the gate");
    await closeOpen(canvas);
    await waitFor(() =>
      expect(cardsIn(canvas, "Under way")).toEqual(["Oil the gate", "Mend the fence"]),
    );
    await expect(canvas.getByRole("button", { name: "Under way 2" })).toBeVisible();
  },
});

const lyingDown = onBoard({ ...byState, folded: [idOf(state, "Given up")] });
/** On a touch screen with room for columns, Fold and "+" are in sight and leave each name whole. */
export const OnATablet = meta.story({
  ...lyingDown,
  parameters: {
    ...lyingDown.parameters,
    viewport: {
      options: { tablet: { name: "Tablet", styles: { width: "1024px", height: "768px" } } },
    },
  },
  globals: { viewport: { value: "tablet" } },
  play: async ({ canvas }) => {
    for (const name of ["Not started", "Waiting for parts", "Under way", "Done"]) {
      const tag = within(await column(canvas, name)).getByText(name);
      await expect(tag.scrollWidth).toBeLessThanOrEqual(tag.clientWidth);
    }
  },
});

/** Where one column shows, a dragged card goes onto another's pill, which has a line around it. */
export const DragOntoAPill = meta.story({
  ...atRest,
  parameters: {
    ...atRest.parameters,
    viewport: {
      options: { small: { name: "Small", styles: { width: "780px", height: "800px" } } },
    },
    a11y: { config: { rules: [{ id: "color-contrast", enabled: false }] } },
  },
  globals: { viewport: { value: "small" } },
  play: async ({ canvas }) => {
    const done = await canvas.findByRole("button", { name: "Done 2" });
    const drag = dragging(cardOf(canvas, "Lay the new path"), done, {});
    await drag.over();
    await waitFor(() => expect(done).toHaveAttribute("data-over"));
    await expect(getComputedStyle(done).boxShadow).toContain("inset");
  },
});

/** Folding is for where all columns show: New here leaves one folded for the wide ones. */
export const NewInAFoldedColumnOnAPhone = meta.story({
  ...onBoard({ ...byState, folded: [idOf(state, "Under way")] }),
  globals: phone,
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Under way 1" }));
    await userEvent.click(canvas.getByRole("button", { name: "New row" }));
    await newPage(canvas);
    await userEvent.keyboard("Oil the gate");
    await closeOpen(canvas);
    await canvas.findByRole("button", { name: "Under way 2" });
    await expect(viewNow(loaded).folded).toEqual([idOf(state, "Under way")]);
  },
});

/** And its offers, one under the other. */
export const WithoutColumnsOnAPhone = meta.story({
  ...onBoard({ name: "Board", layout: "board" }, { properties: [jobs.who, jobs.due] }),
  globals: phone,
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: "Add a Status" })).toBeVisible();
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
});
