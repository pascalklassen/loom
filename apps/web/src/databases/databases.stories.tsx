import type { Page, Property, StoredValue } from "@loom/contract";
import { propertiesOf } from "@loom/databases";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, waitFor, within } from "storybook/test";
import {
  body,
  editColumn,
  gardenJobs,
  known,
  nameIn,
  names,
  phone,
  rowTitles,
  table,
  value,
  valueOf,
  newPage,
  closeOpen,
} from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import { titleOf, writingOn, type Canvas, type Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { ids } from "../../.storybook/sidebar-data.ts";
import { samplePage } from "../pages/page-samples.ts";
import { orpc } from "../rpc/client.ts";
import { change, withProperty, withRow } from "./database-query.ts";
import {
  databasePage,
  jobs,
  nine,
  sixtyRows,
  tenRows,
  type SampleRow,
} from "./database-samples.ts";

// Databases: their page with its rows as a table and as a list, the panel for a
// Property, each value while it is changed, and a row's own page.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

/** A value that another window or Claude changes meanwhile. */
const elsewhere = (loaded: Loaded, { page }: SampleRow, { id }: Property, next: StoredValue) =>
  change(loaded.queryClient as QueryClient, databasePage.id, (now) =>
    withRow(now, page.id, { [id]: next }),
  );

/** One that was just made: the title's column, and what to do next written out. */
export const New = meta.story({
  ...gardenJobs({ rows: [], properties: [] }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("No rows yet.")).toBeVisible();
    await expect(
      within(await names(canvas)).getByRole("button", { name: "Add a Property" }),
    ).toHaveTextContent("Add a Property");
    await expect(canvas.getByRole("button", { name: "New row" })).toBeVisible();
    // It is no text to write in.
    await expect(canvas.queryByRole("textbox", { name: "Text" })).not.toBeInTheDocument();
  },
});

/** Ten rows with a value of each type. The Database is in the tree, its rows aren't. */
export const TenRows = meta.story({
  ...gardenJobs(),
  play: async ({ canvas }) => {
    const rows = within(await table(canvas));
    await expect(rows.getAllByRole("rowheader")).toHaveLength(10);
    await expect(await value(canvas, "Due of Mend the fence")).toHaveTextContent("Today");
    const tree = within(await canvas.findByRole("list", { name: "Projects" }));
    await expect(tree.getByRole("link", { name: "Jobs in the garden" })).toBeVisible();
    await expect(tree.queryByRole("link", { name: "Mend the fence" })).not.toBeInTheDocument();
  },
});

/** 50 rows, and how many more there are. The names of the columns stay in sight further down. */
export const SixtyRows = meta.story({
  ...gardenJobs({ rows: sixtyRows, properties: [jobs.who, jobs.hours] }),
  play: async ({ canvas }) => {
    await table(canvas);
    await expect(rowTitles(canvas)).toHaveLength(50);
    const more = canvas.getByRole("button", { name: "Show 10 more" });
    more.scrollIntoView({ block: "end" });
    const top = canvas.getByRole("main").getBoundingClientRect().top;
    await waitFor(async () =>
      expect(Math.abs((await names(canvas)).getBoundingClientRect().top - top)).toBeLessThan(2),
    );
  },
});

/** Once all of them show, "Show more" is gone, and the first one it showed has the focus. */
export const AllSixtyRows = meta.story({
  ...gardenJobs({ rows: sixtyRows, properties: [jobs.who, jobs.hours] }),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "Show 10 more" }));
    await expect(rowTitles(canvas)).toHaveLength(60);
    await expect(canvas.getByRole("link", { name: "Bed 51" })).toHaveFocus();
    await expect(canvas.queryByRole("button", { name: /^Show/ })).not.toBeInTheDocument();
  },
});

/** What the server hasn't told yet, once that takes a moment. */
export const Loading = meta.story({
  ...gardenJobs({ known: false }),
  play: async ({ canvas }) => {
    const note = await canvas.findByText("Loading the rows…");
    await expect(note).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "New row" })).not.toBeInTheDocument();
  },
});

/** In a Workspace that is closed it takes no new rows; what is in it can still be changed. */
export const InAClosedWorkspace = meta.story({
  ...gardenJobs({ workspaceId: ids.closed }),
  play: async ({ canvas }) => {
    await table(canvas);
    await expect(canvas.getByText(/a Workspace that is closed/)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "New row" })).not.toBeInTheDocument();
    await expect(await nameIn(canvas, "Add a Property")).toBeVisible();
    await expect(await value(canvas, "Who of Mend the fence")).toBeEnabled();
  },
});

/** Under its rows a Database says which Pages link to it, and doesn't count its rows again. */
export const LinkedFromAPage = meta.story({
  ...gardenJobs({ rows: tenRows.slice(0, 3), linked: true }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByText("Linked from 1 Page"));
    const linking = within(await canvas.findByRole("list", { name: "Linked from 1 Page" }));
    await expect(linking.getByRole("link", { name: "Reading list" })).toBeVisible();
    await expect(canvas.queryByText(/inside$/)).not.toBeInTheDocument();
  },
});

const rightOf = (each: Element) => each.getBoundingClientRect().right;

/** Nine columns, scrolled sideways: the titles and "+" stay, the names go along. */
export const WideTableScrolled = meta.story({
  ...gardenJobs({ properties: nine }),
  play: async ({ canvas }) => {
    const sideways = await canvas.findByRole("region", { name: "Table" });
    await expect(sideways.scrollWidth).toBeGreaterThan(sideways.clientWidth);
    // A name that gets the focus takes the table along.
    (await nameIn(canvas, "Where")).focus();
    await waitFor(() => expect(sideways.scrollLeft).toBeGreaterThan(300));
    (document.activeElement as HTMLElement).blur();
    // While it is scrolled on and on, the names go along and never pull it back.
    const nameOfCost = await nameIn(canvas, "Cost");
    const over = sideways.querySelector(`thead [data-column="${jobs.cost.id}"]`)!;
    for (let to = 0; to <= 300; to += 20) {
      sideways.scrollLeft = to;
      await new Promise(requestAnimationFrame);
      await expect(sideways.scrollLeft).toBe(to);
      await expect(Math.abs(rightOf(nameOfCost.parentElement!) - rightOf(over))).toBeLessThan(2);
    }
    const { left } = sideways.getBoundingClientRect();
    const title = canvas.getByRole("rowheader", { name: "Mend the fence" });
    await expect(Math.abs(title.getBoundingClientRect().left - left)).toBeLessThan(2);
    // A column's name stands over its values.
    const cost = await value(canvas, "Cost of Mend the fence");
    await expect(Math.abs(rightOf(nameOfCost) - rightOf(cost))).toBeLessThan(2);
  },
});

/** With "Full width" the same nine have all the room beside the sidebar. */
export const FullWidth = meta.story({
  ...gardenJobs({ properties: nine, at: { ...databasePage, wide: true } }),
  globals: { viewport: { value: "wide" } },
  play: async ({ canvas }) => {
    const sideways = await canvas.findByRole("region", { name: "Table" });
    const main = canvas.getByRole("main");
    await expect(sideways.clientWidth).toBeGreaterThan(72 * 16);
    await expect(main.scrollWidth).toBe(main.clientWidth);
  },
});

/** Many columns and no row yet: "+" keeps its place at the right, and all names can be reached. */
export const WideTableWithoutRows = meta.story({
  ...gardenJobs({ rows: [], properties: nine }),
  play: async ({ canvas }) => {
    const add = await nameIn(canvas, "Add a Property");
    const { left, right, top, height } = add.getBoundingClientRect();
    await expect(
      document.elementFromPoint((left + right) / 2, top + height / 2)?.closest("button"),
    ).toBe(add);
    // The names that don't fit are reached all the same.
    const sideways = canvas.getByRole("region", { name: "Table" });
    const last = await nameIn(canvas, "Where");
    last.focus();
    await waitFor(() => expect(sideways.scrollLeft).toBeGreaterThan(0));
    await waitFor(() =>
      expect(last.getBoundingClientRect().right).toBeLessThanOrEqual(
        add.getBoundingClientRect().left,
      ),
    );
    last.blur();
    sideways.scrollLeft = 0;
  },
});

/** New Database in New: an empty one, with the caret in its title. */
export const MadeFromNew = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    const head = within(canvas.getByRole("navigation", { name: "Sidebar" }));
    await userEvent.click(head.getByRole("button", { name: "New" }));
    (await body().findByRole("menuitem", { name: "Database" })).focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(await body().findByRole("menuitem", { name: "Empty" }));
    await waitFor(async () => expect(await titleOf(canvas)).toHaveValue(""));
    await waitFor(async () => expect(await titleOf(canvas)).toHaveFocus());
    await expect(canvas.getByText("No rows yet.")).toBeVisible();
    // On from the title is its first row.
    await userEvent.keyboard("Plants{Enter}");
    await expect(canvas.getByRole("button", { name: "New row" })).toHaveFocus();
  },
});

const blank = samplePage("9a000000-0000-4000-8000-000000000031", "Books", 1);
/** An empty Page offers to be a Database instead; a line says what happened, with Undo. */
export const MadeOfAnEmptyPage = meta.story({
  ...writingOn(blank),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Make it a Database" }));
    await expect(await canvas.findByText("No rows yet.")).toBeVisible();
    await expect(await titleOf(canvas)).toHaveValue("Books");
    const said = await body().findByText("This Page is a Database now.");
    await waitFor(() => expect(said).toBeVisible());
  },
});

/** Undo gives the text back; the offer goes once something is written. */
export const MakingUndone = meta.story({
  ...writingOn(blank),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Make it a Database" }));
    await userEvent.click(await body().findByRole("button", { name: "Undo" }));
    const text = await canvas.findByRole("textbox", { name: "Text" });
    const offer = await canvas.findByRole("button", { name: "Make it a Database" });
    await userEvent.click(text);
    await userEvent.keyboard("A list");
    await waitFor(() => expect(offer).not.toBeInTheDocument());
  },
});

/** Someone gave it a Property meanwhile: Undo leaves it a Database, and says so. */
export const MakingNotUndone = meta.story({
  ...writingOn(blank),
  play: async ({ canvas, userEvent, loaded }) => {
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.database.takeBack.mutationKey(), {
      mutationFn: async ({ changes }: { changes: number[] }) => ({
        changes,
        left: [{ page: blank.id, left: [{ what: "database" }] }],
      }),
    });
    await userEvent.click(await canvas.findByRole("button", { name: "Make it a Database" }));
    await userEvent.click(await body().findByRole("button", { name: "Undo" }));
    const said = await body().findByText("It stays a Database");
    await waitFor(() => expect(said).toBeVisible());
    await expect(canvas.getByText("No rows yet.")).toBeVisible();
  },
});

const addRow = (canvas: Canvas) => canvas.getByRole("button", { name: "Add a row" });

/** New opens a row as the View says, on top of the others, with the caret in its title. */
export const NewRowNamed = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "New row" }));
    await newPage(canvas);
    await expect(rowTitles(canvas)[0]).toBe("Untitled");
    await userEvent.keyboard("Rake the leaves");
    await waitFor(() => expect(rowTitles(canvas)[0]).toBe("Rake the leaves"));
    await closeOpen(canvas);
    await waitFor(() =>
      expect(canvas.getByRole("link", { name: "Rake the leaves" })).toHaveFocus(),
    );
    await expect(rowTitles(canvas)).toHaveLength(11);
  },
});

/** At the end of the rows Enter would keep its title alone; Tab goes on to its first value. */
export const NewRow = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await userEvent.click(addRow(canvas));
    await expect(canvas.getByRole("textbox", { name: "Title" })).toHaveFocus();
    await userEvent.keyboard("Rake the leaves{Tab}");
    await waitFor(() =>
      expect(canvas.getByRole("textbox", { name: "Who of Rake the leaves" })).toHaveFocus(),
    );
    await expect(rowTitles(canvas).at(-1)).toBe("Rake the leaves");
    await userEvent.keyboard("Kim{Enter}");
    await expect(await value(canvas, "Who of Rake the leaves")).toHaveTextContent("Kim");
  },
});

/** Enter keeps a row and starts the next one under it, until one is left empty. */
export const RowsTypedOneAfterTheOther = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await userEvent.click(addRow(canvas));
    await userEvent.keyboard("Rake the leaves{Enter}Net the pond{Enter}Oil the gate{Enter}");
    const typed = ["Rake the leaves", "Net the pond", "Oil the gate"];
    await waitFor(() => expect(rowTitles(canvas).slice(10, 13)).toEqual(typed));
    await expect(canvas.getByRole("textbox", { name: "Title" })).toHaveFocus();
    await expect(rowTitles(canvas)).toHaveLength(14);
    await waitFor(() => expect(canvas.getByRole("link", { name: "Oil the gate" })).toBeVisible());
    await userEvent.keyboard("{Enter}");
    await expect(rowTitles(canvas)).toHaveLength(13);
    await expect(canvas.getByRole("link", { name: "Oil the gate" })).toHaveFocus();
    // The next one, half typed.
    await userEvent.click(addRow(canvas));
    await userEvent.keyboard("Turn the soil{Enter}Mulch the ro");
    await waitFor(() => expect(canvas.getByRole("link", { name: "Turn the soil" })).toBeVisible());
    await expect(rowTitles(canvas).slice(-3)).toEqual(["Oil the gate", "Turn the soil", ""]);
  },
});

/** Where more rows are under them, those that are typed stand under the last one that shows, and all show. */
export const RowsTypedOverHiddenOnes = meta.story({
  ...gardenJobs({ rows: sixtyRows }),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await userEvent.click(addRow(canvas));
    await userEvent.keyboard("Rake the leaves{Enter}Net the pond{Enter}{Enter}");
    await waitFor(() =>
      expect(rowTitles(canvas).slice(50)).toEqual(["Rake the leaves", "Net the pond"]),
    );
    await waitFor(() => expect(canvas.getByRole("link", { name: "Net the pond" })).toHaveFocus());
    await expect(canvas.getByRole("button", { name: "Show 10 more" })).toBeVisible();
    // Whoever goes on elsewhere still finds them there.
    canvas.getByRole("button", { name: "New row" }).focus();
    await expect(rowTitles(canvas)).toHaveLength(52);
  },
});

/** One that the server refuses is typed again, before the next. */
export const TypedRowRefused = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent, loaded }) => {
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.page.create.mutationKey(), {
      mutationFn: () => Promise.reject(new Error("The disk is full.")),
    });
    await table(canvas);
    await userEvent.click(addRow(canvas));
    await userEvent.keyboard("Rake the leaves{Enter}");
    const said = await body().findByText("Couldn't make the row");
    await waitFor(() => expect(said).toBeVisible());
    const field = await canvas.findByRole("textbox", { name: "Title" });
    await waitFor(() => expect(field).toHaveFocus());
    await expect(field).toHaveValue("Rake the leaves");
    await expect(rowTitles(canvas)).toHaveLength(11);
  },
});

/** What is typed after Tab before the server has made the row goes into its first value all the same. */
export const TypedBeforeTheRowIsThere = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent, loaded }) => {
    const { promise: made, resolve: make } = Promise.withResolvers<Page>();
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.page.create.mutationKey(), {
      mutationFn: () => made,
    });
    await table(canvas);
    await userEvent.click(addRow(canvas));
    await userEvent.keyboard("Rake the leaves{Tab}Kim{Tab}");
    const place = { parentId: databasePage.id, position: -1 };
    make(samplePage(crypto.randomUUID(), "Rake the leaves", 0, place));
    await expect(await canvas.findByRole("link", { name: "Rake the leaves" })).toBeVisible();
    await expect(await value(canvas, "Who of Rake the leaves")).toHaveTextContent("Kim");
    await waitFor(() =>
      expect(canvas.getByRole("textbox", { name: "Hours of Rake the leaves" })).toHaveFocus(),
    );
  },
});

/** Whoever goes on to another cell before the server has made the last one stays there. */
export const WentOnBeforeTheRowIsThere = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent, loaded }) => {
    const { promise: made, resolve: make } = Promise.withResolvers<Page>();
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.page.create.mutationKey(), {
      mutationFn: () => made,
    });
    await table(canvas);
    await userEvent.click(addRow(canvas));
    await userEvent.keyboard("Rake the leaves{Enter}{Escape}");
    const other = canvas.getByRole("link", { name: "Mend the fence" });
    other.focus();
    const place = { parentId: databasePage.id, position: -1 };
    make(samplePage(crypto.randomUUID(), "Rake the leaves", 0, place));
    await expect(await canvas.findByRole("link", { name: "Rake the leaves" })).toBeVisible();
    await expect(other).toHaveFocus();
  },
});

/** One that is closed as it came leaves nothing behind. */
export const NewRowLeft = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    const add = canvas.getByRole("button", { name: "New row" });
    await userEvent.click(add);
    await newPage(canvas);
    await expect(rowTitles(canvas)).toHaveLength(11);
    await closeOpen(canvas);
    await waitFor(() => expect(rowTitles(canvas)).toHaveLength(10));
    await waitFor(() => expect(add).toHaveFocus());
  },
});

/** The same for a title that is typed at the end of the rows: without one there is no row. */
export const TypedRowLeft = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    for (const leave of ["{Escape}", "{Enter}"]) {
      await userEvent.click(addRow(canvas));
      await expect(rowTitles(canvas)).toHaveLength(11);
      await userEvent.keyboard(leave);
      await expect(rowTitles(canvas)).toHaveLength(10);
      await expect(addRow(canvas)).toHaveFocus();
    }
    await userEvent.click(addRow(canvas));
    await userEvent.click(canvas.getByRole("button", { name: "New row" }));
    await newPage(canvas);
    await expect(rowTitles(canvas)).toHaveLength(11);
  },
});

/** "+" after the last column: a name, then what it holds. */
export const PanelForANewProperty = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await nameIn(canvas, "Add a Property"));
    const panel = within(await body().findByRole("dialog", { name: "New Property" }));
    await expect(panel.getByRole("textbox", { name: "Name" })).toHaveFocus();
    await userEvent.keyboard("Helpers");
    for (const type of ["Text", "Number", "Checkbox", "Date"]) {
      await expect(panel.getByRole("button", { name: type })).toBeVisible();
    }
  },
});

/** Its type makes it: the column is there, and its name has the focus. */
export const PropertyAdded = meta.story({
  ...gardenJobs({ rows: tenRows.slice(0, 3) }),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await nameIn(canvas, "Add a Property"));
    await userEvent.keyboard("Helpers");
    await userEvent.click(body().getByRole("button", { name: "Text" }));
    await waitFor(async () => expect(await nameIn(canvas, "Helpers")).toHaveFocus());
    await expect(propertiesOf(known(loaded).setup).at(-1)).toMatchObject({
      name: "Helpers",
      type: "text",
    });
  },
});

/** Two can't share a name, which stands under it at once. */
export const NameThatIsTaken = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await nameIn(canvas, "Add a Property"));
    await userEvent.keyboard("hours");
    await expect(
      await body().findByText("There is already a Property called “Hours”."),
    ).toBeVisible();
  },
});

/** "Edit" in the menu of a column's name opens its panel, with that name and its type. */
export const PanelOfAProperty = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    const panel = await editColumn(canvas, userEvent, "Who");
    await waitFor(() => expect(panel.getByRole("textbox", { name: "Name" })).toHaveFocus());
    await expect(panel.getByRole("textbox", { name: "Name" })).toHaveValue("Who");
    await expect(panel.getByText("Text")).toBeVisible();
  },
});

/** Another name is typed in that panel, and Enter keeps it. */
export const RenamingAProperty = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent, loaded }) => {
    const field = (await editColumn(canvas, userEvent, "Who")).getByRole("textbox", {
      name: "Name",
    });
    await waitFor(() => expect(field).toHaveFocus());
    await userEvent.clear(field);
    await userEvent.type(field, "Helper{Enter}");
    await expect(await nameIn(canvas, "Helper")).toBeVisible();
    await waitFor(() => expect(known(loaded).setup.properties[0]!.name).toBe("Helper"));
  },
});

/** The rows' titles have a name too, which is changed in the same way; more of them there isn't to set up. */
export const RenamingTheTitle = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Title");
    const field = panel.getByRole("textbox", { name: "Name" });
    await waitFor(() => expect(field).toHaveFocus());
    await expect(panel.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
    await userEvent.clear(field);
    await userEvent.type(field, "Job{Enter}");
    await expect(await nameIn(canvas, "Job")).toBeVisible();
    await waitFor(() => expect(known(loaded).setup.titleName).toBe("Job"));
    await expect(within(await table(canvas)).getByText("Job")).toBeInTheDocument();
    // What is typed for a new row goes by it as well.
    await userEvent.click(addRow(canvas));
    await expect(await canvas.findByRole("textbox", { name: "Job" })).toHaveFocus();
  },
});

/** A name that a Property has can't be theirs. */
export const ATitleNameThatIsTaken = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Title");
    const field = panel.getByRole("textbox", { name: "Name" });
    await userEvent.clear(field);
    await userEvent.type(field, "who");
    await expect(panel.getByRole("alert")).toHaveTextContent(
      "There is already a Property called “Who”.",
    );
    await expect(known(loaded).setup.titleName).toBeUndefined();
  },
});

/** A text is typed where it stands. */
export const ChangingAText = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await value(canvas, "Who of Mend the fence"));
    const field = await canvas.findByRole("textbox", { name: "Who of Mend the fence" });
    await waitFor(() => expect(field).toHaveFocus());
    await expect(field).toHaveValue("Kim");
  },
});

/** Enter keeps, Tab goes on, Esc leaves it as it was. */
export const KeptAndLeft = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent, loaded }) => {
    const fence = tenRows[1]!;
    await userEvent.click(await value(canvas, "Who of Mend the fence"));
    await userEvent.keyboard("{Control>}a{/Control}Robin{Enter}");
    await expect(await value(canvas, "Who of Mend the fence")).toHaveTextContent("Robin");
    await expect(await value(canvas, "Who of Mend the fence")).toHaveFocus();
    await waitFor(() => expect(valueOf(loaded, fence, jobs.who)).toBe("Robin"));
    // Enter opens it again, and Tab keeps it and goes on to the next one.
    await userEvent.keyboard("{Enter}{Control>}a{/Control}Kim{Tab}");
    const hours = await canvas.findByRole("textbox", { name: "Hours of Mend the fence" });
    await waitFor(() => expect(hours).toHaveFocus());
    await waitFor(() => expect(valueOf(loaded, fence, jobs.who)).toBe("Kim"));
    await userEvent.keyboard("{Control>}a{/Control}99{Escape}");
    await expect(await value(canvas, "Hours of Mend the fence")).toHaveTextContent("6");
    await expect(valueOf(loaded, fence, jobs.hours)).toBe(6);
  },
});

/** A number, typed as the person writes one. */
export const ChangingANumber = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await value(canvas, "Hours of Prune the apple trees"));
    const field = await canvas.findByRole("textbox", { name: "Hours of Prune the apple trees" });
    await waitFor(() => expect(field).toHaveFocus());
  },
});

/** What can't be read stays open and says so; nothing is kept. */
export const NotANumber = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await value(canvas, "Hours of Mend the fence"));
    await userEvent.keyboard("{Control>}a{/Control}a day{Enter}");
    const field = await canvas.findByRole("textbox", { name: "Hours of Mend the fence" });
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(await body().findByRole("alert")).toBeVisible();
    await expect(field).toHaveFocus();
    await expect(valueOf(loaded, tenRows[1]!, jobs.hours)).toBe(6);
  },
});

/** A press ticks a Checkbox, and one more takes the tick away. */
export const Ticked = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent, loaded }) => {
    const pruned = await canvas.findByRole("checkbox", { name: "Done of Prune the apple trees" });
    await userEvent.click(pruned);
    await expect(pruned).not.toBeChecked();
    await waitFor(() => expect(valueOf(loaded, tenRows[0]!, jobs.done)).toBeUndefined());
    const mended = canvas.getByRole("checkbox", { name: "Done of Mend the fence" });
    await userEvent.click(mended);
    await expect(mended).toBeChecked();
    await waitFor(() => expect(valueOf(loaded, tenRows[1]!, jobs.done)).toBe(true));
  },
});

/** A Date: typed, one of three quick ones, or a day of the calendar. */
export const ChangingADate = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await value(canvas, "Due of Order seed potatoes"));
    const panel = within(await body().findByRole("dialog", { name: "Due of Order seed potatoes" }));
    await waitFor(() => expect(panel.getByRole("textbox")).toHaveFocus());
    for (const quick of ["Today", "Tomorrow", "In a week", "No date"]) {
      await expect(panel.getByRole("button", { name: quick })).toBeVisible();
    }
  },
});

/** "5 Jan" is the next one, and "No date" empties it. */
export const DateTyped = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent, loaded }) => {
    const potatoes = tenRows[2]!;
    await userEvent.click(await value(canvas, "Due of Order seed potatoes"));
    await body().findByRole("dialog", { name: "Due of Order seed potatoes" });
    await userEvent.keyboard("{Control>}a{/Control}5 Jan{Enter}");
    await waitFor(() => expect(valueOf(loaded, potatoes, jobs.due)).toBe("2027-01-05"));
    await waitFor(() => expect(body().queryByRole("dialog")).not.toBeInTheDocument());
    await userEvent.click(await value(canvas, "Due of Order seed potatoes"));
    await userEvent.click(await body().findByRole("button", { name: "No date" }));
    await waitFor(() => expect(valueOf(loaded, potatoes, jobs.due)).toBeUndefined());
  },
});

/** A time and an end are typed after the day, and stay when another day is picked. */
export const TimeTyped = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent, loaded }) => {
    const due = () => value(canvas, "Due of Order seed potatoes");
    const held = () => valueOf(loaded, tenRows[2]!, jobs.due);
    await userEvent.click(await due());
    await body().findByRole("dialog", { name: "Due of Order seed potatoes" });
    await userEvent.keyboard("{Control>}a{/Control}tomorrow 14:30 to 16:00{Enter}");
    await waitFor(() => expect(held()).toBe("2026-12-16T14:30/2026-12-16T16:00"));
    await expect(await due()).toHaveTextContent("Tomorrow, 14:30–16:00");
    await userEvent.click(await due());
    await userEvent.click(await body().findByRole("button", { name: "In a week" }));
    await waitFor(() => expect(held()).toBe("2026-12-22T14:30/2026-12-22T16:00"));
    await userEvent.click(await due());
    await userEvent.keyboard("{Control>}a{/Control}5 Jan 25:00{Enter}");
    await expect(await body().findByRole("alert")).toHaveTextContent("This isn't a date.");
    await userEvent.keyboard("{Control>}a{/Control}5 Jan to 8 Jan{Enter}");
    await waitFor(() => expect(held()).toBe("2027-01-05/2027-01-08"));
  },
});

/** The lines under the calendar have the same: a time, then an end an hour later, each with its X. */
export const TimeAndEndAdded = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent, loaded }) => {
    const held = () => valueOf(loaded, tenRows[2]!, jobs.due);
    await userEvent.click(await value(canvas, "Due of Order seed potatoes"));
    const panel = within(await body().findByRole("dialog", { name: "Due of Order seed potatoes" }));
    await userEvent.click(panel.getByRole("button", { name: "Tomorrow" }));
    await userEvent.click(await value(canvas, "Due of Order seed potatoes"));
    const its = within(await body().findByRole("dialog", { name: "Due of Order seed potatoes" }));
    await userEvent.click(its.getByRole("button", { name: "Add a time" }));
    const time = its.getByLabelText("Time", { selector: "input" });
    await waitFor(() => expect(time).toHaveFocus());
    await userEvent.keyboard("25{Enter}");
    await expect(its.getByRole("alert")).toHaveTextContent("Write it like 14:30.");
    await userEvent.clear(time);
    await userEvent.type(time, "1430");
    await userEvent.click(its.getByRole("button", { name: "Add an end" }));
    await waitFor(() => expect(held()).toBe("2026-12-16T14:30/2026-12-16T15:30"));
    await expect(its.getByRole("textbox", { name: "Due of Order seed potatoes" })).toHaveValue(
      "16 Dec 2026, 14:30–15:30",
    );
    await expect(its.getByRole("button", { name: "Last day: Tomorrow" })).toBeVisible();
  },
});

/** An end is picked in the same calendar, and one that is before the first day begins it. */
export const LastDayPicked = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent, loaded }) => {
    const held = () => valueOf(loaded, tenRows[1]!, jobs.due);
    const open = async () => {
      await userEvent.click(await value(canvas, "Due of Mend the fence"));
      return within(await body().findByRole("dialog", { name: "Due of Mend the fence" }));
    };
    const its = await open();
    await userEvent.click(its.getByRole("button", { name: "Add an end" }));
    await expect(its.getByRole("button", { name: "Last day: Pick a day" })).toBeVisible();
    await userEvent.click(its.getByRole("button", { name: "Friday, 18 December 2026" }));
    await waitFor(() => expect(held()).toBe("2026-12-15/2026-12-18"));
    const again = await open();
    await userEvent.click(again.getByRole("button", { name: /^Last day/ }));
    await userEvent.click(again.getByRole("button", { name: "Thursday, 10 December 2026" }));
    await waitFor(() => expect(held()).toBe("2026-12-10/2026-12-15"));
    const last = await open();
    await userEvent.click(last.getByRole("button", { name: "Remove the end" }));
    await waitFor(() => expect(held()).toBe("2026-12-10"));
  },
});

/** One Date can have a reminder of its own, which a bell beside it says and other words keep. */
export const ItsOwnReminder = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent, loaded }) => {
    const held = () => valueOf(loaded, tenRows[1]!, jobs.due);
    const open = async () => {
      await userEvent.click(await value(canvas, "Due of Mend the fence"));
      return within(await body().findByRole("dialog", { name: "Due of Mend the fence" }));
    };
    const its = await open();
    await userEvent.click(its.getByRole("button", { name: "Remind me" }));
    await waitFor(() => expect(held()).toBe("2026-12-15 -0dT09:00"));
    await userEvent.click(its.getByRole("button", { name: "Reminder: On the day" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "The day before" }));
    const time = its.getByLabelText("Reminder: at which time");
    await userEvent.clear(time);
    await userEvent.type(time, "18:00{Enter}");
    await waitFor(() => expect(held()).toBe("2026-12-15 -1dT18:00"));
    const words = its.getByRole("textbox", { name: "Due of Mend the fence" });
    await userEvent.clear(words);
    await userEvent.type(words, "tomorrow 14:30{Enter}");
    await waitFor(() => expect(held()).toBe("2026-12-16T14:30 -1dT18:00"));
    await expect(await value(canvas, "Due of Mend the fence")).toHaveAccessibleName(
      "Due of Mend the fence: Tomorrow, 14:30. Reminds the day before at 18:00",
    );
    const again = await open();
    await userEvent.click(again.getByRole("button", { name: "Reminder: The day before" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "10 minutes before" }));
    await waitFor(() => expect(held()).toBe("2026-12-16T14:30 -10m"));
  },
});

/** What someone else wrote while a field was only open stays: nothing was typed over it. */
export const LeftWithoutTyping = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent, loaded }) => {
    const [pruned, , potatoes] = tenRows as [SampleRow, SampleRow, SampleRow];
    const hours = () => canvas.getByRole("textbox", { name: "Hours of Prune the apple trees" });
    await userEvent.click(await value(canvas, "Hours of Prune the apple trees"));
    await waitFor(() => expect(hours()).toHaveFocus());
    elsewhere(loaded, pruned, jobs.hours, 77);
    await userEvent.keyboard("{Tab}");
    await expect(await value(canvas, "Hours of Prune the apple trees")).toHaveTextContent("77");
    await userEvent.click(await value(canvas, "Hours of Prune the apple trees"));
    await waitFor(() => expect(hours()).toHaveFocus());
    elsewhere(loaded, pruned, jobs.hours, 78);
    await userEvent.click(canvas.getByRole("rowheader", { name: "Order seed potatoes" }));
    await expect(await value(canvas, "Hours of Prune the apple trees")).toHaveTextContent("78");

    await userEvent.click(await value(canvas, "Due of Order seed potatoes"));
    await body().findByRole("dialog", { name: "Due of Order seed potatoes" });
    elsewhere(loaded, potatoes, jobs.due, "2027-03-09");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(body().queryByRole("dialog")).not.toBeInTheDocument());
    await expect(await value(canvas, "Due of Order seed potatoes")).toHaveTextContent("9 Mar");
    await expect(valueOf(loaded, potatoes, jobs.due)).toBe("2027-03-09");
  },
});

/** A Property's name that only stood in its field stays as someone else made it meanwhile. */
export const NameLeftWithoutTyping = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent, loaded }) => {
    const field = (await editColumn(canvas, userEvent, "Who")).getByRole("textbox", {
      name: "Name",
    });
    await waitFor(() => expect(field).toHaveFocus());
    change(loaded.queryClient as QueryClient, databasePage.id, (now) =>
      withProperty(now, jobs.who.id, (each) => ({ ...each, name: "Helper" })),
    );
    await waitFor(() => expect(field).toHaveValue("Helper"));
    await userEvent.keyboard("{Enter}");
    await expect(await nameIn(canvas, "Helper")).toBeVisible();
    await expect(known(loaded).setup.properties[0]!.name).toBe("Helper");
  },
});

/** What the server wouldn't keep goes back to what it was, and says why. */
export const ValueNotKept = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent, loaded }) => {
    const refused = fn(async () => Promise.reject(new Error("Loom has no room left on its disk.")));
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.database.setValues.mutationKey(), {
      mutationFn: refused,
    });
    await userEvent.click(await value(canvas, "Who of Mend the fence"));
    await userEvent.keyboard("{Control>}a{/Control}Robin{Enter}");
    const trouble = await body().findByText("Couldn't change Who of “Mend the fence”");
    await waitFor(() => expect(trouble).toBeVisible());
    await expect(body().getByText(/^“Robin” wasn't kept\./)).toBeVisible();
    await expect(await value(canvas, "Who of Mend the fence")).toHaveTextContent("Kim");
    await expect(refused).toHaveBeenCalledOnce();
  },
});

/** What is searched for in the page is found in the rows' titles and values too. */
export const FoundInTheRows = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await userEvent.keyboard("{Control>}f{/Control}");
    const search = within(await body().findByRole("search", { name: "Find in Page" }));
    await userEvent.type(search.getByRole("textbox"), "robin");
    // Not the names of columns, nor what a screen reader alone is told.
    await waitFor(() => expect(search.getByText("1 of 5")).toBeVisible());
  },
});

/** A row's own menu, with what there is to do with a Page. */
export const ARowsMenu = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    const more = await canvas.findByRole("button", { name: "More for Mend the fence" });
    await userEvent.click(more);
    for (const name of ["Open as a page", "Move to…", "Delete"]) {
      await expect(await body().findByRole("menuitem", { name })).toBeVisible();
    }
  },
});

/** Its rows go with it, and are called that. */
export const ADatabaseDeleted = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    const tree = within(await canvas.findByRole("list", { name: "Projects" }));
    tree.getByRole("link", { name: "Jobs in the garden" }).focus();
    await userEvent.click(tree.getByRole("button", { name: "More for Jobs in the garden" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Delete" }));
    const said = await body().findByText("It's in the Trash, with its 10 rows.");
    await waitFor(() => expect(said).toBeVisible());
  },
});

const fence = tenRows[1]!;
/** "+" on a Database's row in the tree makes a row, and opens it. */
export const RowFromTheTree = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    const tree = within(await canvas.findByRole("list", { name: "Projects" }));
    tree.getByRole("link", { name: "Jobs in the garden" }).focus();
    await userEvent.click(tree.getByRole("button", { name: "New in Jobs in the garden" }));
    await waitFor(async () => expect(await titleOf(canvas)).toHaveValue(""));
    await waitFor(async () => expect(await titleOf(canvas)).toHaveFocus());
    await expect(await value(canvas, "Who of Untitled")).toHaveTextContent("Empty");
    await expect(tree.queryByRole("link", { name: "Untitled" })).not.toBeInTheDocument();
  },
});

/** A row's own page: its Properties under the title, then its text. */
export const RowPage = meta.story({
  ...gardenJobs({ at: fence.page }),
  play: async ({ canvas }) => {
    await expect(await value(canvas, "Who of Mend the fence")).toHaveTextContent("Kim");
    const way = canvas.getByRole("navigation", { name: "Breadcrumb" });
    await expect(within(way).getByRole("link", { name: "Jobs in the garden" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Add a Property" })).toBeVisible();
  },
});

/** Before the server has told what it holds, nothing shows that would move down. */
export const RowPageLoading = meta.story({
  ...gardenJobs({ at: fence.page, known: false }),
  play: async ({ canvas }) => {
    await expect(await titleOf(canvas)).toHaveValue("Mend the fence");
    await expect(canvas.queryByRole("textbox", { name: "Text" })).not.toBeInTheDocument();
  },
});

/** "Add a Property" under them opens the same panel; Esc closes it and leaves the focus there. */
export const PropertyFromARowsPage = meta.story({
  ...gardenJobs({ at: fence.page }),
  play: async ({ canvas, userEvent }) => {
    const add = await canvas.findByRole("button", { name: "Add a Property" });
    await userEvent.click(add);
    await expect(await body().findByRole("dialog", { name: "New Property" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body().queryByRole("dialog")).not.toBeInTheDocument());
    await expect(add).toHaveFocus();
    await userEvent.keyboard("{Enter}Helpers");
    await userEvent.click(await body().findByRole("button", { name: "Text" }));
    await expect(await value(canvas, "Helpers of Mend the fence")).toHaveTextContent("Empty");
  },
});

/** Back from a row returns to the same place among the rows, with as many shown. */
export const BackFromARow = meta.story({
  ...gardenJobs({ rows: sixtyRows, properties: [jobs.who, jobs.hours] }),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "Show 10 more" }));
    const row = canvas.getByRole("link", { name: "Bed 55" });
    row.scrollIntoView({ block: "center" });
    const main = canvas.getByRole("main");
    const was = main.scrollTop;
    await expect(was).toBeGreaterThan(500);
    await userEvent.click(canvas.getByRole("button", { name: "More for Bed 55" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Open as a page" }));
    await waitFor(async () => expect(await titleOf(canvas)).toHaveValue("Bed 55"));
    await waitFor(() => expect(main.scrollTop).toBe(0));
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await table(canvas);
    await waitFor(() => expect(Math.abs(main.scrollTop - was)).toBeLessThan(2));
  },
});

/** Where there is no room for columns: titles, and up to three of what they hold. */
export const ListOnAPhone = meta.story({
  ...gardenJobs(),
  globals: phone,
  play: async ({ canvas }) => {
    const list = within(await canvas.findByRole("list", { name: "Table" }));
    await expect(list.getAllByRole("listitem")).toHaveLength(10);
    await expect(canvas.queryByRole("table")).not.toBeInTheDocument();
    await expect(list.getByRole("link", { name: /Mend the fence/ })).toHaveTextContent(
      "Kim, Hours 6, Today",
    );
  },
});

export const NewOnAPhone = meta.story({
  ...gardenJobs({ rows: [], properties: [] }),
  globals: phone,
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("No rows yet.")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Add a Property" })).toBeVisible();
  },
});

/** The new row's page covers the list. */
export const NewRowOnAPhone = meta.story({
  ...gardenJobs(),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "New row" }));
    await newPage(canvas);
  },
});

/** Under the list a row for each line that is typed. */
export const RowsTypedOnAPhone = meta.story({
  ...gardenJobs(),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Add a row" }));
    await userEvent.keyboard("Rake the leaves{Enter}");
    await canvas.findByRole("link", { name: /^Rake the leaves/ });
    await expect(canvas.getByRole("textbox", { name: "Title" })).toHaveFocus();
  },
});

/** A list has no column for a new Property, so a line says that it is there. */
export const PropertyAddedOnAPhone = meta.story({
  ...gardenJobs({ rows: [], properties: [] }),
  globals: phone,
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Add a Property" }));
    await userEvent.type(await body().findByRole("textbox", { name: "Name" }), "Helpers");
    await userEvent.click(body().getByRole("button", { name: "Text" }));
    const said = await body().findByText("Every row has the Property “Helpers” now.");
    await waitFor(() => expect(said).toBeVisible());
    await expect(propertiesOf(known(loaded).setup)).toHaveLength(1);
  },
});

/** The panel as a sheet at the bottom edge. The keyboard waits for a tap on the name. */
export const PanelOnAPhone = meta.story({
  ...gardenJobs({ at: fence.page }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Add a Property" }));
    const sheet = await body().findByRole("dialog", { name: "New Property" });
    await waitFor(() =>
      expect(window.innerHeight - sheet.getBoundingClientRect().bottom).toBeLessThan(10),
    );
    await expect(within(sheet).getByRole("textbox", { name: "Name" })).not.toHaveFocus();
  },
});

export const DateOnAPhone = meta.story({
  ...gardenJobs({ at: fence.page }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await value(canvas, "Due of Mend the fence"));
    await expect(
      await body().findByRole("dialog", { name: "Due of Mend the fence" }),
    ).toBeVisible();
  },
});

export const RowPageOnAPhone = meta.story({
  ...gardenJobs({ at: fence.page }),
  globals: phone,
  play: async ({ canvas }) => {
    await expect(await value(canvas, "Hours of Mend the fence")).toHaveTextContent("6");
  },
});
