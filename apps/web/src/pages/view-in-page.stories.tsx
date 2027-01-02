import {
  titleColumn,
  type Page,
  type PageStyle,
  type Property,
  type TrashEntry,
  type View,
} from "@loom/contract";
import { newView } from "@loom/databases";
import { pageFormat, viewsIn, type ViewAttrs } from "@loom/pages";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fireEvent, screen, waitFor, within } from "storybook/test";
import { intoTheTrash } from "../../.storybook/database-answers.ts";
import {
  body,
  dragging,
  hasMadeRoom,
  known,
  phone,
  rowTitles,
  table,
  titleIn,
  value,
  newPage,
  closeOpen,
} from "../../.storybook/database-story.ts";
import {
  caretIn,
  outline,
  paste,
  serverOf,
  textOf,
  writingOn,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { PageChanges } from "../chats/page-changes.tsx";
import {
  databasePage,
  jobs,
  lateness,
  optionIn,
  picked,
  seedDatabase,
  seedToday,
  setupOf,
  tenRows,
  tenTasks,
  type SampleRow,
  type SampleView,
} from "../databases/database-samples.ts";
import {
  linkedPages,
  ofSpecs,
  ofTasks,
  sevenTasks,
  seedSpecs,
  seedTasks,
  specsPage,
  tasksPage,
} from "../databases/linked-samples.ts";
import { useShownRows } from "../databases/shown-rows.ts";
import { trashQuery } from "../trash/trash-query.ts";
import { seedHistory } from "./history-samples.ts";
import { columns, docOf, heading, line, pageIds, samplePage, wideColumns } from "./page-samples.ts";
import { pagesQuery } from "./pages-query.ts";

// A View of a Database in a Page's text: the two lists it starts from, its rows among
// the words, and what it does as a block.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const plan = samplePage(pageIds.plan, "Beds for next year", 50);
const garden: Page = { ...databasePage, icon: "🌿" };
const { state, size, plans } = picked;
const properties = [state, jobs.who, jobs.due, size, plans];
const mended = tenRows[1]!.page.title;
const pruned = tenRows[0]!.page.title;

/** The jobs in the garden, and two that came later. The fence and the beds are for this Page. */
const rows: SampleRow[] = [
  ...tenRows.map(({ page, values }, index) => ({
    page,
    values: {
      ...values,
      ...tenTasks[index]!.values,
      ...([1, 8].includes(index) ? { [plans.id]: [plan.id] } : {}),
    },
  })),
  ...["Oil the gate", "Store the pots"].map((title, index) => ({
    page: samplePage(`ba000000-0000-4000-8000-00000000010${index}`, title, 20, {
      parentId: databasePage.id,
      position: 100 + index,
    }),
    values: {},
  })),
];
const views: SampleView[] = [
  { name: "All jobs" },
  {
    name: "Still to do",
    filters: [{ property: state.id, test: "not", value: "done" }],
    sorts: [{ property: jobs.due.id, down: false }],
  },
  { name: "Board", layout: "board", by: state.id, shown: [jobs.who.id, jobs.due.id] },
];
const setup = setupOf(properties, views);

/** A block with a View like this one, of the jobs in the garden unless told. */
const viewOf = (asked: Partial<ViewAttrs> = {}) => {
  const { name = null, ...others } = asked;
  const {
    id: _id,
    position: _at,
    ...settings
  } = newView({ shown: [], ...others, name: "" }, 0, "");
  return { type: "view", attrs: { database: garden.id, ...settings, name } };
};
/** One View more in such a block. */
const oneMore = (name: string, asked: Partial<ViewAttrs> = {}) => {
  const { database: _id, more: _more, ...settings } = viewOf(asked).attrs as ViewAttrs;
  return { ...settings, name };
};
const threeColumns = [state.id, jobs.who.id, jobs.due.id];
const aTable = viewOf({ shown: threeColumns });
const forThisPage = viewOf({
  shown: [state.id, plans.id],
  filters: [{ property: plans.id, test: "this-page" }],
});
const isDone = { property: state.id, test: "is", value: "done" } as const;

const before = "What is left to do before the frost comes, by who does it.";
const after = "The rest waits until March.";
const around = (...blocks: Parameters<typeof docOf>) => docOf(line(before), ...blocks, line(after));

/** The Page with this text, and the jobs in the garden with their rows. */
function planning(
  doc: ReturnType<typeof docOf>,
  {
    databases = [garden],
    more,
    on = plan,
  }: {
    on?: Page;
    databases?: Page[];
    more?: (queryClient: QueryClient, loaded: Loaded) => void;
  } = {},
) {
  const story = writingOn(on, doc);
  return {
    ...story,
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      const undo = story.beforeEach({ loaded });
      const queryClient = loaded.queryClient as QueryClient;
      useShownRows.setState({ most: {}, aside: {}, column: {}, tab: {} });
      queryClient.setQueryData(pagesQuery.queryKey, [
        on,
        ...databases,
        ...rows.map(({ page }) => page),
      ]);
      seedDatabase(queryClient, garden.id, setup, rows);
      more?.(queryClient, loaded);
      return undo;
    },
  };
}

/** A View of the Specs, whose Formulas read the Tasks that link to them. */
const specsShown = viewOf({
  database: specsPage.id,
  shown: [ofSpecs.finished.id, ofSpecs.hours.id],
});
/** The two Databases, with the Hours of the Tasks as this. Without `tasks` only their setup is known. */
function seedPlans(
  queryClient: QueryClient,
  now: Partial<Property> = {},
  tasks: typeof sevenTasks | null = sevenTasks,
) {
  const { state: done, spec, hours } = ofTasks;
  queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (pages = []) => [
    ...pages,
    ...linkedPages(),
  ]);
  if (now.deleted) seedTasks(queryClient, sevenTasks, [done, spec, hours]);
  if (now.deleted) intoTheTrash(queryClient, tasksPage.id, hours);
  seedTasks(queryClient, tasks, [done, spec, { ...hours, ...now }]);
  seedSpecs(queryClient, [ofSpecs.finished, ofSpecs.hours]);
}

// ---------------------------------------------------------------- hands

const server = (loaded: Loaded) => serverOf(loaded, plan.id);
/** The Views in the text as the server has it. */
const viewsNow = (loaded: Loaded) => viewsIn(server(loaded).doc);
const becomes = (loaded: Loaded, ...lines: string[]) =>
  waitFor(() => expect(outline(server(loaded).doc)).toBe(lines.join("\n")));
/** A View in an outline, which has a line for it as for any block without words. */
const aView = "---";

const list = (name: string) => screen.findByRole("listbox", { name });
const databaseList = () => list("Pick a Database");
const viewList = () => list(`Start from a View of “${garden.title}”`);
const offered = (box: HTMLElement) =>
  within(box)
    .getAllByRole("option")
    .map((each) => each.textContent);

const blocks = async (canvas: Canvas): Promise<HTMLElement[]> => {
  const text: HTMLElement = await textOf(canvas);
  return [...text.querySelectorAll<HTMLElement>(".view-block")];
};
/** The link to this row, which the sidebar has too. */
const nameOf = async (canvas: Canvas, title: string) =>
  within(await textOf(canvas)).findByRole("link", { name: title });
/** The way to its Database's own page. */
const wayTo = (canvas: Canvas, title = garden.title) => nameOf(canvas, `Open ${title}`);
/** Its tabs. */
const tabsOf = async (canvas: Canvas) =>
  within(await canvas.findByRole("tablist", { name: `Views of ${garden.title}` }));
const tab = async (canvas: Canvas, name: string) =>
  (await tabsOf(canvas)).findByRole("tab", { name });
const more = (canvas: Canvas) =>
  canvas.findByRole("button", { name: `More for the View ${garden.title}` });
const item = (name: string | RegExp) => body().findByRole("menuitem", { name });
/** As a browser sends it: by its `keyCode` an editor knows it, which `userEvent` leaves out. */
const arrow = async (to: "Up" | "Down") =>
  fireEvent.keyDown(document.activeElement!, {
    key: `Arrow${to}`,
    code: `Arrow${to}`,
    keyCode: to === "Up" ? 38 : 40,
  });
const isHeld = (block: HTMLElement) =>
  waitFor(() => expect(block.matches(".ProseMirror-selectednode, [data-marked]")).toBe(true));
/** The blue lies over all of it, also over what has a layer of its own, as the names over its rows. */
async function isAllBlue(block: HTMLElement): Promise<void> {
  const fill = getComputedStyle(block, "::after");
  await expect(fill.backgroundColor).toMatch(/^rgba\(35, 131, 226/);
  await expect(getComputedStyle(block).isolation).toBe("isolate");
  const layers = [...block.querySelectorAll("*")].map((each) =>
    Number.parseInt(getComputedStyle(each).zIndex, 10),
  );
  const highest = Math.max(...layers.filter((layer) => !Number.isNaN(layer)));
  await expect(Number(fill.zIndex)).toBeGreaterThan(highest);
}
async function caretAtEnd(canvas: Canvas, words: string): Promise<void> {
  const element = await within(await textOf(canvas)).findByText(words);
  caretIn(element, words.length);
}

// ---------------------------------------------------------------- the two lists

const kitchen = samplePage("ba000000-0000-4000-8000-000000000201", "Recipes to try", 90, {
  database: true,
});
const releases = samplePage("ba000000-0000-4000-8000-000000000202", "Releases", 70, {
  database: true,
  projectId: "docs",
});

/** First which Database. One of another Project says so, and a new one is made inside this Page. */
export const TheDatabases = meta.story({
  ...planning(docOf(line(before), line("")), { databases: [garden, kitchen, releases] }),
  play: async ({ canvas, userEvent }) => {
    const text = await textOf(canvas);
    text.focus();
    document.getSelection()!.collapse(text.lastElementChild, 0);
    await userEvent.keyboard("/view{Enter}");
    const box = await databaseList();
    await expect(offered(box)).toEqual([
      `🌿${garden.title}`,
      "Recipes to try",
      expect.stringMatching(/^Releases.+/),
      "New Databasein this Page",
    ]);
    // What was typed is gone, and the keys are still the text's.
    await expect(text.lastElementChild).toHaveTextContent(/^$/);
    await expect(text).toHaveFocus();
    await expect(text).toHaveAttribute(
      "aria-activedescendant",
      within(box).getAllByRole("option")[0]!.id,
    );
  },
});

/** Then the View to start from, by its name. */
export const TheViewsOfADatabase = meta.story({
  ...planning(docOf(line(before), line("")), { databases: [garden, kitchen] }),
  play: async ({ canvas, userEvent }) => {
    const text = await textOf(canvas);
    text.focus();
    document.getSelection()!.collapse(text.lastElementChild, 0);
    await userEvent.keyboard("/view{Enter}jobs{Enter}");
    await expect(offered(await viewList())).toEqual(["All jobsTable", "Still to doTable", "Board"]);
  },
});

/** From the keyboard alone, and back a step with Esc. What was picked is a copy: the two are separate. */
export const PickedByTheKeyboard = meta.story({
  ...planning(docOf(line(before), line("")), { databases: [garden, kitchen] }),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    text.focus();
    document.getSelection()!.collapse(text.lastElementChild, 0);
    await userEvent.keyboard("/view{Enter}{Enter}");
    await viewList();
    await userEvent.keyboard("{Escape}");
    await databaseList();
    await userEvent.keyboard("{Enter}still{Enter}");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    await waitFor(() =>
      expect(viewsNow(loaded)).toEqual([
        expect.objectContaining({
          database: garden.id,
          name: "Still to do",
          filters: views[1]!.filters,
          sorts: views[1]!.sorts,
        }),
      ]),
    );
    await waitFor(() => expect(rowTitles(canvas)[0]).toBe("Fix the water butt"));
    // Its own from here on: the Database's View stays as it was.
    await userEvent.click(await more(canvas));
    (await item("Layout")).focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(await item("Board"));
    await waitFor(() => expect(viewsNow(loaded)[0]).toMatchObject({ layout: "board" }));
    const inDatabase = known(loaded).setup.views.map((each: View) => each.layout);
    await expect(inDatabase).toEqual(["table", "table", "board"]);
  },
});

/** The words typed for one that isn't there are the new one's title. It shows here once it is made. */
export const NewDatabaseInThisPage = meta.story({
  ...planning(docOf(line(before), line(""))),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    text.focus();
    document.getSelection()!.collapse(text.lastElementChild, 0);
    await userEvent.keyboard("/view{Enter}Seeds to buy");
    await expect(offered(await databaseList())).toEqual([
      "New Database “Seeds to buy”in this Page",
    ]);
    await userEvent.keyboard("{Enter}");
    await wayTo(canvas, "Seeds to buy");
    const pages = (loaded.queryClient as QueryClient).getQueryData(pagesQuery.queryKey)!;
    const made = pages.find(({ title }) => title === "Seeds to buy")!;
    await expect(made).toMatchObject({ parentId: plan.id, database: true });
    await waitFor(() => expect(viewsNow(loaded).map((each) => each.database)).toEqual([made.id]));
    await expect(await canvas.findByRole("button", { name: "New row" })).toBeVisible();
  },
});

// ---------------------------------------------------------------- in a Page

/**
 * No title of its own: its one View is a tab, as on the Database's page. A row leads to its
 * Page; ten show, and the words go on under them.
 */
export const ATable = meta.story({
  ...planning(around(aTable)),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await expect(rowTitles(canvas)).toHaveLength(10);
    await expect(await wayTo(canvas)).toHaveAttribute("href", `/pages/${garden.id}`);
    await expect(await tab(canvas, "Table")).toHaveAttribute("aria-selected", "true");
    await expect(within(await textOf(canvas)).queryByText(garden.title)).toBeNull();
    await expect(await nameOf(canvas, mended)).toHaveAttribute(
      "href",
      `/pages/${tenRows[1]!.page.id}`,
    );
    await userEvent.click(canvas.getByRole("button", { name: /^Show/ }));
    await waitFor(() => expect(rowTitles(canvas)).toHaveLength(12));
  },
});

export const ABoard = meta.story({
  ...planning(around(viewOf({ layout: "board", by: state.id, shown: [jobs.who.id, jobs.due.id] }))),
  play: async ({ canvas }) => {
    await expect(await wayTo(canvas)).toBeVisible();
    await expect(await canvas.findByText("Under way")).toBeVisible();
  },
});

/** The month of the days its rows have, in the middle of the text. */
export const ACalendar = meta.story({
  ...planning(around(viewOf({ layout: "calendar", on: jobs.due.id, shown: [jobs.who.id] }))),
  play: async ({ canvas }) => {
    await expect(await wayTo(canvas)).toBeVisible();
    await expect(await canvas.findByRole("button", { name: "Today" })).toBeVisible();
    await expect(await canvas.findByRole("link", { name: /^Mend the fence/ })).toBeVisible();
  },
});

/** What it is set up to show is this block's; a value is the row's, wherever it shows. */
export const ItsSettingsAreTheBlocks = meta.story({
  ...planning(around(aTable, heading(1, "Done"), viewOf({ shown: [state.id], filters: [isDone] }))),
  play: async ({ canvas, loaded, userEvent }) => {
    await waitFor(() => expect(canvas.getAllByRole("table")).toHaveLength(2));
    const [first, second] = (await blocks(canvas)).map((each) => within(each));
    await expect(rowTitles(second!)).toHaveLength(3);
    await userEvent.click(await value(first!, `State of ${mended}`));
    await userEvent.click(await body().findByRole("option", { name: "Done" }));
    await waitFor(() => expect(rowTitles(second!)).toHaveLength(4));
    await userEvent.click(first!.getByRole("button", { name: "Sort" }));
    await expect(viewsNow(loaded).map(({ filters }) => filters.length)).toEqual([0, 1]);
  },
});

/**
 * In a locked Page its rows are the Database's as ever, and change; only how it is set up stays,
 * so a line says that. A row that is locked itself keeps its title.
 */
export const InALockedPage = meta.story({
  ...planning(
    around(viewOf({ shown: threeColumns, filters: [{ ...isDone, test: "not" }], name: "To do" })),
    {
      more: (queryClient) =>
        queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (pages) =>
          pages?.map((page) =>
            [plan.id, tenRows[1]!.page.id].includes(page.id) ? { ...page, locked: true } : page,
          ),
        ),
    },
  ),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await expect(await textOf(canvas)).toHaveAttribute("contenteditable", "false");
    await expect(canvas.queryByRole("button", { name: "Filter" })).toBeNull();
    await expect(canvas.queryByRole("button", { name: "Add a View" })).toBeNull();
    await expect(
      canvas.queryByRole("button", { name: `More for the View ${garden.title}` }),
    ).toBeNull();
    await expect(canvas.getByRole("button", { name: "New row" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: `Rename ${mended}` })).toBeNull();

    await userEvent.click(await value(canvas, `State of ${mended}`));
    await userEvent.click(await body().findByRole("option", { name: "Done" }));
    await waitFor(async () =>
      expect(await value(canvas, `State of ${mended}`)).toHaveTextContent("Done"),
    );
  },
});

const byState = { property: state.id };
/** Its groups and totals are the block's own as well. */
export const GroupsInAPage = meta.story({
  ...planning(
    around(
      viewOf({
        shown: threeColumns,
        groups: byState,
        totals: [{ property: jobs.due.id, total: "earliest" }],
      }),
    ),
  ),
  play: async ({ canvas, loaded, userEvent }) => {
    const underWay = await canvas.findByRole("button", { name: /^Under way \d+ rows?$/ });
    await expect(await canvas.findByRole("group", { name: "Totals" })).toHaveTextContent(
      "Earliest5 Dec",
    );
    await userEvent.click(underWay);
    await waitFor(() => expect(underWay).toHaveAttribute("aria-expanded", "false"));
    const folded = [optionIn(state, "Under way").id];
    await waitFor(() => expect(viewsNow(loaded)[0]).toMatchObject({ groups: byState, folded }));
  },
});

/** It shows the Views its Database has, which are the same there and here. */
export const ADashboardInAPage = meta.story({
  ...planning(
    around(
      viewOf({
        layout: "dashboard",
        filters: [{ property: plans.id, test: "this-page" }],
        tiles: [
          { view: setup.views[2]!.id, wide: true },
          { view: setup.views[1]!.id, wide: true },
        ],
      }),
    ),
  ),
  play: async ({ canvas }) => {
    const board = (await canvas.findByRole("link", { name: "Board" })).closest("li")!;
    // The dashboard asks for links to this Page, and each View for what it asks for itself.
    await expect(within(board).getAllByRole("listitem")).toHaveLength(2);
    await expect(canvas.getByRole("link", { name: "Still to do" })).toBeVisible();
  },
});

/** Its totals as figures, over the text like a headline. */
export const FiguresInAPage = meta.story({
  ...planning(
    docOf(
      viewOf({
        layout: "figures",
        totals: [
          { property: titleColumn, total: "count" },
          { property: jobs.due.id, total: "earliest" },
          { property: jobs.who.id, total: "filled" },
        ],
        filters: [{ property: state.id, test: "not", value: "done" }],
      }),
      line(before),
      line(after),
    ),
  ),
  play: async ({ canvas }) => {
    const all = within(await canvas.findByRole("list", { name: garden.title }));
    await expect(all.getAllByRole("button").map(({ textContent }) => textContent)).toEqual([
      "9Rows",
      "YesterdayEarliest Due",
      "6Who filled in",
    ]);
  },
});

/** Its rows drawn, for each State. */
export const AChartInAPage = meta.story({
  ...planning(
    docOf(
      line(before),
      viewOf({
        layout: "chart",
        groups: { property: state.id },
        chart: { kind: "parts", running: false },
      }),
      line(after),
    ),
  ),
  play: async ({ canvas }) => {
    const chart = within(await canvas.findByRole("group", { name: garden.title }));
    await expect(await chart.findByText(/^Rows, 12 in all$/)).toBeVisible();
    await expect(chart.getAllByRole("listitem").length).toBeGreaterThan(1);
  },
});

/** Only here a filter can ask for this Page. A new row is linked to it. */
export const ThisPageInAFilter = meta.story({
  ...planning(around(viewOf({ shown: [state.id, plans.id] }))),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Filter" }));
    const panel = within(await body().findByRole("dialog", { name: "Filter" }));
    await userEvent.click(panel.getByRole("button", { name: "Add a condition" }));
    await userEvent.click(await item("Plans"));
    await expect(
      await panel.findByRole("button", { name: "What Plans must be: is this Page" }),
    ).toBeVisible();
    await waitFor(() =>
      expect(viewsNow(loaded)[0]!.filters).toEqual([{ property: plans.id, test: "this-page" }]),
    );
    // The rest of the window waits while a panel is open.
    const titles = () => canvas.getAllByRole("rowheader", { hidden: true }).map(titleIn);
    await waitFor(() => expect(titles()).toEqual([mended, "Plan the beds"]));
  },
});

export const ANewRowForThisPage = meta.story({
  ...planning(around(forThisPage)),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "New row" }));
    await newPage(canvas);
    await userEvent.keyboard("Net the cabbages");
    await closeOpen(canvas);
    await nameOf(canvas, "Net the cabbages");
    const pages = (loaded.queryClient as QueryClient).getQueryData(pagesQuery.queryKey)!;
    const made = pages.find(({ title }) => title === "Net the cabbages")!;
    await expect(known(loaded).rows.find(({ page }) => page === made.id)?.values).toMatchObject({
      [plans.id]: [plan.id],
    });
  },
});

/** This Page as a Template, with these Databases in it. */
const asTemplate = (...databases: Page[]) =>
  planning(around(forThisPage), {
    more: (queryClient) =>
      queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (pages = []) =>
        pages.map((page) =>
          [plan, ...databases].some(({ id }) => id === page.id)
            ? { ...page, template: plan.id }
            : page,
        ),
      ),
  });

/** In a Template there is no New: the row would be a real one, for a Page nobody is to see. */
export const NoNewInATemplate = meta.story({
  ...asTemplate(),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/^Template for /)).toBeVisible();
    await expect(await canvas.findByRole("button", { name: /^Filter/ })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "New row" })).toBeNull();
    await expect(canvas.queryByRole("button", { name: "Templates" })).toBeNull();
  },
});

/** Unless its Database is in the same one: a row there is copied along. */
export const NewInADatabaseOfTheTemplate = meta.story({
  ...asTemplate(garden),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: "New row" })).toBeVisible();
  },
});

/** It says which of its rows are there, and has none for this Page. */
export const NoRowForThisPage = meta.story({
  ...planning(
    around(
      viewOf({
        shown: threeColumns,
        filters: [{ property: plans.id, test: "this-page" }, isDone],
      }),
    ),
  ),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("No row fits this filter.")).toBeVisible();
  },
});

// ---------------------------------------------------------------- several Views, as tabs

const withTabs = viewOf({
  name: "Everything",
  shown: threeColumns,
  more: [
    oneMore("Done", { shown: [state.id], filters: [isDone] }),
    oneMore("Board", { layout: "board", by: state.id, shown: [jobs.who.id] }),
  ],
});
const tabNames = async (canvas: Canvas) =>
  (await tabsOf(canvas)).getAllByRole("tab").map((each) => each.textContent);

/** Under a heading that is the Page's: tabs and buttons on one line, and a press shows another View. */
export const SeveralViews = meta.story({
  ...planning(docOf(line(before), heading(1, "Jobs"), withTabs, line(after))),
  play: async ({ canvas, loaded, userEvent }) => {
    await expect(await tabNames(canvas)).toEqual(["Everything", "Done", "Board"]);
    await waitFor(() => expect(rowTitles(canvas)).toHaveLength(10));
    await userEvent.click(await tab(canvas, "Done"));
    await waitFor(() => expect(rowTitles(canvas)).toHaveLength(3));
    // Which one shows is no change of the Page.
    await expect(viewsNow(loaded)[0]).toMatchObject({ name: "Everything", filters: [] });
  },
});

/** What is set while another one shows is that one's. */
export const SetUpBehindTheFirst = meta.story({
  ...planning(around(withTabs)),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await tab(canvas, "Done"));
    await userEvent.click(await more(canvas));
    (await item("Layout")).focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(await item("Board"));
    await waitFor(() =>
      expect(viewsNow(loaded)[0]).toMatchObject({
        layout: "table",
        more: [{ name: "Done", layout: "board", filters: [isDone] }, { name: "Board" }],
      }),
    );
  },
});

/** "+" makes one more, which shows and gets its name. The first one had none until then. */
export const OneMoreView = meta.story({
  ...planning(around(aTable)),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Add a View" }));
    await userEvent.click(await item("Table"));
    const panel = within(await screen.findByRole("dialog", { name: "New View" }));
    const name = await panel.findByRole("textbox", { name: "Name" });
    await expect(name).toHaveValue("Table 2");
    await userEvent.clear(name);
    await userEvent.type(name, "This month{Enter}");
    await waitFor(async () => expect(await tabNames(canvas)).toEqual(["Table", "This month"]));
    await expect(await tab(canvas, "This month")).toHaveAttribute("aria-selected", "true");
    await expect(viewsNow(loaded)).toHaveLength(1);
    // The Database's own Views stay as they are.
    await expect(known(loaded).setup.views).toHaveLength(3);
  },
});

/** Or a copy of one that the Database has. */
export const CopiedFromTheDatabase = meta.story({
  ...planning(around(aTable)),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Add a View" }));
    (await item(`Copy from ${garden.title}`)).focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(await item("Still to do"));
    await waitFor(() =>
      expect(viewsNow(loaded)[0]!.more).toEqual([
        expect.objectContaining({ name: "Still to do", filters: views[1]!.filters }),
      ]),
    );
  },
});

/** In another order, also when the first one goes back; it stays the one that shows and has the focus. */
export const TabsInAnotherOrder = meta.story({
  ...planning(around(withTabs)),
  play: async ({ canvas, userEvent }) => {
    (await tab(canvas, "Everything")).focus();
    await userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}");
    await waitFor(async () =>
      expect(await tabNames(canvas)).toEqual(["Done", "Everything", "Board"]),
    );
    const moved = await tab(canvas, "Everything");
    await expect(moved).toHaveAttribute("aria-selected", "true");
    await waitFor(() => expect(moved).toHaveFocus());
    await userEvent.keyboard("{ArrowLeft}");
    await waitFor(() => expect(rowTitles(canvas)).toHaveLength(3));
  },
});

/** The first one deleted: the next one is the first then. Undo has it back. */
export const AViewDeleted = meta.story({
  ...planning(around(withTabs)),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await more(canvas));
    await userEvent.click(await item("Delete this View"));
    await waitFor(async () => expect(await tabNames(canvas)).toEqual(["Done", "Board"]));
    await waitFor(() => expect(rowTitles(canvas)).toHaveLength(3));
    (await textOf(canvas)).focus();
    await userEvent.keyboard("{Control>}z{/Control}");
    await waitFor(async () =>
      expect(await tabNames(canvas)).toEqual(["Everything", "Done", "Board"]),
    );
  },
});

/** On a phone the tabs wrap, and the buttons stand under them. */
export const SeveralViewsOnAPhone = meta.story({
  ...planning(docOf(heading(1, "Jobs"), withTabs, line(after))),
  globals: phone,
  play: async ({ canvas }) => {
    await expect(await tabNames(canvas)).toHaveLength(3);
    await expect(await canvas.findByRole("button", { name: "New row" })).toBeVisible();
  },
});

export const SeveralViewsInGerman = meta.story({
  ...planning(docOf(heading(1, "Arbeiten"), withTabs, line(after))),
  globals: { language: "de-DE" },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("link", { name: `${garden.title} öffnen` })).toBeVisible();
  },
});

// ---------------------------------------------------------------- without the line over its rows

const bare = { hidesControls: true };
/** Opens its "…", which shows once it has the focus. */
const openMore = async (
  canvas: Canvas,
  userEvent: { keyboard: (keys: string) => Promise<void> },
) => {
  (await more(canvas)).focus();
  await userEvent.keyboard("{Enter}");
};
const noControls = async (canvas: Canvas) => {
  await expect(canvas.queryByRole("tablist")).toBeNull();
  for (const name of [/^Filter/, /^Sort/, "Find rows", "New row", "Add a Property"]) {
    await expect(canvas.queryByRole("button", { name })).toBeNull();
  }
};

/** A Page that is set up shows its figures and rows alone; "…" stands over each under the pointer. */
export const ControlsHidden = meta.story({
  ...planning(
    docOf(
      viewOf({
        layout: "figures",
        totals: [
          { property: titleColumn, total: "count" },
          { property: jobs.due.id, total: "earliest" },
        ],
        ...bare,
      }),
      heading(1, "Still to do"),
      line("Tick it off once it is done."),
      viewOf({ shown: threeColumns, filters: [{ ...isDone, test: "not" }], ...bare }),
      line(after),
    ),
  ),
  play: async ({ canvas }) => {
    await table(canvas);
    await expect(rowTitles(canvas)).toHaveLength(9);
    await noControls(canvas);
  },
});

/** From its "…", which keeps the focus and has the way back. It is one step to take back. */
export const HidingTheControls = meta.story({
  ...planning(around(aTable)),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await more(canvas));
    await userEvent.click(await item("Hide controls"));
    await waitFor(() => expect(viewsNow(loaded)).toEqual([expect.objectContaining(bare)]));
    await noControls(canvas);
    await waitFor(async () => expect(await more(canvas)).toHaveFocus());
    await expect(await more(canvas)).toBeVisible();
    await userEvent.click(await more(canvas));
    await userEvent.click(await item("Show controls"));
    await expect(await canvas.findByRole("button", { name: "Filter" })).toBeVisible();
    await expect(await tab(canvas, "Table")).toBeVisible();
    (await textOf(canvas)).focus();
    await userEvent.keyboard("{Control>}z{/Control}");
    await waitFor(() => expect(canvas.queryByRole("tablist")).toBeNull());
  },
});

/** What went with the line is in "…": the other Views, a new row, Find rows and the Database. */
export const WithoutItsControls = meta.story({
  ...planning(around({ ...withTabs, attrs: { ...withTabs.attrs, ...bare } })),
  play: async ({ canvas, userEvent }) => {
    await openMore(canvas, userEvent);
    await expect(await item(`Open ${garden.title}`)).toBeVisible();
    await expect(body().queryByRole("menuitem", { name: "Rename" })).toBeNull();
    await userEvent.click(await item("Find rows"));
    await userEvent.type(await canvas.findByRole("textbox", { name: "Find rows" }), "fence");
    await waitFor(() => expect(rowTitles(canvas)).toEqual([mended]));
    await userEvent.keyboard("{Escape}");
    await waitFor(async () => expect(await more(canvas)).toHaveFocus());

    await openMore(canvas, userEvent);
    await userEvent.click(await item("New row"));
    await newPage(canvas);
    await userEvent.keyboard("Net the cabbages");
    await closeOpen(canvas);
    await nameOf(canvas, "Net the cabbages");

    await openMore(canvas, userEvent);
    (await item("Views")).focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(await item("Done"));
    await waitFor(() => expect(rowTitles(canvas)).toHaveLength(3));
  },
});

/** Under a thumb "…" always shows, on a line of its own. */
export const ControlsHiddenOnAPhone = meta.story({
  ...planning(docOf(heading(1, "Jobs"), viewOf({ shown: threeColumns, ...bare }), line(after))),
  globals: phone,
  play: async ({ canvas }) => {
    await expect(await more(canvas)).toBeVisible();
    await noControls(canvas);
  },
});

/** In a locked Page they stay hidden, and no line says how the View is set up. */
export const ControlsHiddenInALockedPage = meta.story({
  ...planning(
    around(viewOf({ shown: threeColumns, filters: [{ ...isDone, test: "not" }], ...bare })),
    {
      more: (queryClient) =>
        queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (pages) =>
          pages?.map((page) => (page.id === plan.id ? { ...page, locked: true } : page)),
        ),
    },
  ),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await noControls(canvas);
    await expect(canvas.queryByText(/State is not Done/)).toBeNull();
    await openMore(canvas, userEvent);
    await expect(await item("New row")).toBeVisible();
    await expect(body().queryByRole("menuitem", { name: "Show controls" })).toBeNull();
  },
});

/** The row's dots and tick, and the line between the columns, which is in their middle: where each stands. */
const besideRow = async (row: HTMLElement) => {
  const text = row.closest<HTMLElement>(".page-text")!;
  const [left, right] = [...text.querySelectorAll("[data-column]:has(> *)")]
    .filter((each) => each.parentElement!.parentElement!.matches("[data-columns]"))
    .map((each) => each.getBoundingClientRect());
  const edge = text.querySelector(".column-edge")!;
  const drawn = getComputedStyle(edge, "::after");
  const lineEnd =
    edge.getBoundingClientRect().left +
    Number.parseFloat(drawn.left) +
    Number.parseFloat(drawn.width);
  const beside = row.matches("tr")
    ? document.querySelector<HTMLElement>(`[data-beside-row="${row.dataset["row"]}"]`)!
    : row;
  const boxOf = (what: string) => beside.querySelector(what)?.getBoundingClientRect();
  const lineMiddle = lineEnd - Number.parseFloat(drawn.width) / 2;
  await expect(lineMiddle).toBeCloseTo((left!.right + right!.left) / 2, 0);
  return {
    left: left!,
    right: right!,
    lineEnd,
    dots: boxOf("[data-row-handle]")!,
    // A feed has none.
    tick: boxOf("[role=checkbox]")!,
  };
};

/** In a column, the dots and ticks of its rows stand clear of the line that is dragged to size it. */
export const InAColumn = meta.story({
  ...planning(
    docOf(
      line(before),
      wideColumns(
        [3, 9],
        [heading(1, "Before the frost"), line("The gate first, then what is left of the beds.")],
        [heading(1, "Jobs"), viewOf({ shown: [state.id] }), line(after)],
      ),
    ),
    { on: { ...plan, wide: true } },
  ),
  play: async ({ canvas, userEvent }) => {
    const row = (await canvas.findByRole("rowheader", { name: mended })).closest<HTMLElement>(
      "tr",
    )!;
    await userEvent.hover(row);
    const tick = await canvas.findByRole("checkbox", { name: `Select ${mended}` });
    await userEvent.click(tick);
    await expect(row).toHaveClass("picked-row");
    const at = await besideRow(row);
    await expect(at.tick.left).toBeGreaterThan(at.lineEnd);
    await expect(at.tick.left).toBeGreaterThanOrEqual(at.dots.right);
    // As far from the fill as that is from the words.
    await expect(at.right.left - at.tick.right).toBeCloseTo(8, 0);
  },
});

/** A list's rows are filled a little past their words, and what is beside them is as far from that. */
export const AListInAColumn = meta.story({
  ...planning(
    docOf(
      line(before),
      columns(
        [heading(1, "Before the frost"), line("The gate first, then what is left of the beds.")],
        [heading(1, "Jobs"), viewOf({ layout: "list", shown: [state.id] }), line(after)],
      ),
    ),
  ),
  play: async ({ canvas, userEvent }) => {
    const title = await canvas.findByRole("link", { name: new RegExp(`^${mended}`) });
    const row = title.closest<HTMLElement>("li")!;
    title.focus();
    await userEvent.keyboard(" ");
    await expect(row).toHaveClass("picked-row");
    const at = await besideRow(row);
    await expect(at.tick.left).toBeGreaterThan(at.lineEnd);
    await expect(at.tick.left).toBeGreaterThanOrEqual(at.dots.right);
    await expect(row.getBoundingClientRect().left - at.tick.right).toBeCloseTo(8, 0);
  },
});

const inCards: PageStyle = {
  cards: {
    on: ["columns", "views"],
    fill: "plain",
    edge: "thin",
    corners: 14,
    spacing: "normal",
  },
};
const besideWordsInCards = (what: Partial<View>) =>
  planning(
    docOf(
      line(before),
      wideColumns(
        [3, 9],
        [heading(1, "Before the frost"), line("The gate first, then what is left of the beds.")],
        [viewOf({ shown: [state.id], ...what })],
      ),
    ),
    { on: { ...plan, wide: true, style: inCards } },
  );

/** Cards are as near to each other as ever, and a tick is clear of the line between them too. */
export const AListInACard = meta.story({
  ...besideWordsInCards({ layout: "list" }),
  play: async ({ canvas, userEvent }) => {
    const title = await canvas.findByRole("link", { name: new RegExp(`^${mended}`) });
    const row = title.closest<HTMLElement>("li")!;
    title.focus();
    await userEvent.keyboard(" ");
    await expect(row).toHaveClass("picked-row");
    const at = await besideRow(row);
    await expect(at.right.left - at.left.right).toBeCloseTo(14, 0);
    await expect(at.tick.left).toBeGreaterThan(at.lineEnd);
    await expect(at.tick.left).toBeGreaterThanOrEqual(at.dots.right);
    await expect(row.getBoundingClientRect().left).toBeGreaterThan(at.tick.right);
  },
});

/** The same for a table. */
export const ATableInACard = meta.story({
  ...besideWordsInCards({}),
  play: async ({ canvas, userEvent }) => {
    const row = (await canvas.findByRole("rowheader", { name: mended })).closest<HTMLElement>(
      "tr",
    )!;
    await userEvent.hover(row);
    await userEvent.click(await canvas.findByRole("checkbox", { name: `Select ${mended}` }));
    await expect(row).toHaveClass("picked-row");
    const at = await besideRow(row);
    await expect(at.right.left - at.left.right).toBeCloseTo(14, 0);
    await expect(at.tick.left).toBeGreaterThan(at.lineEnd);
    await expect(at.tick.left).toBeGreaterThanOrEqual(at.dots.right);
    await expect(row.getBoundingClientRect().left).toBeGreaterThan(at.tick.right);
  },
});

/** In a feed the dots are beside the fill that an entry has under the pointer, which goes past its words. */
export const AFeedInAColumn = meta.story({
  ...planning(
    docOf(
      line(before),
      columns(
        [heading(1, "Before the frost"), line("The gate first, then what is left of the beds.")],
        [heading(1, "Jobs"), viewOf({ layout: "feed", shown: [state.id] }), line(after)],
      ),
    ),
  ),
  play: async ({ canvas }) => {
    const title = await canvas.findByRole("link", { name: new RegExp(`^${mended}`) });
    const at = await besideRow(title.closest<HTMLElement>("li")!);
    await expect(at.dots.right).toBeLessThanOrEqual(title.getBoundingClientRect().left);
  },
});

/** The grip stands at its upper edge then, clear of the tick beside the names of its columns. */
export const HeldByItsGripWithoutControls = meta.story({
  ...planning(around(viewOf({ shown: threeColumns, ...bare }))),
  play: async ({ canvas }) => {
    await table(canvas);
    const [block] = await blocks(canvas);
    const { left, top } = block!.getBoundingClientRect();
    await fireEvent.pointerMove(await nameOf(canvas, mended), {
      pointerId: 1,
      pointerType: "mouse",
      clientX: left + 40,
      clientY: top + 120,
    });
    const grip = await canvas.findByRole("button", { name: "Move or change this block" });
    const at = grip.getBoundingClientRect();
    await expect(Math.abs(at.top + at.height / 2 - top)).toBeLessThan(8);
    // It only shows under the pointer, but has its place.
    const all = block!.querySelector("[data-on-screen] [role=checkbox]")!;
    await expect(at.bottom).toBeLessThanOrEqual(all.getBoundingClientRect().top);
  },
});

// ---------------------------------------------------------------- as a block

/** The caret stops on it, and typing never replaces it. Tab goes into it, Esc comes back. */
export const HeldByTheKeyboard = meta.story({
  ...planning(around(aTable)),
  play: async ({ canvas, loaded, userEvent }) => {
    await table(canvas);
    await caretAtEnd(canvas, before);
    await arrow("Down");
    const [block] = await blocks(canvas);
    await isHeld(block!);
    await userEvent.keyboard("beans");
    await becomes(loaded, before, aView, after);
    await userEvent.tab();
    await expect(await tab(canvas, "Table")).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect(await textOf(canvas)).toHaveFocus();
    await isHeld(block!);
    await userEvent.keyboard("{Enter}Beans");
    await becomes(loaded, before, aView, "Beans", after);
    await arrow("Up");
    await isHeld(block!);
  },
});

/** Its "…" has the block's own ways after the View's. A move is one step to take back. */
export const ItsMenu = meta.story({
  ...planning(around(aTable)),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await more(canvas));
    await waitFor(() => expect(body().getByRole("menu")).toBeVisible());
    const names = body()
      .getAllByRole("menuitem")
      .map((each: HTMLElement) => each.textContent);
    await expect(names).toEqual([
      "Properties",
      expect.stringMatching(/^Layout/),
      expect.stringMatching(/^Group by/),
      "Sub-items",
      "Open rows",
      "Totals",
      "Colors",
      "Due date",
      "Add sprints",
      "Quick note",
      "Rename",
      "Hide controls",
      expect.stringMatching(/^Move up/),
      expect.stringMatching(/^Move down/),
      "Remove from this Page",
    ]);
  },
});

export const MovedAndRemoved = meta.story({
  ...planning(around(aTable)),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await more(canvas));
    await userEvent.click(await item(/^Move up/));
    await becomes(loaded, aView, before, after);
    // It is drawn anew there, and the way back to the menu with it.
    await waitFor(async () => expect(await more(canvas)).toHaveFocus());
    await userEvent.click(await more(canvas));
    await expect(await item(/^Move up/)).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(await item("Remove from this Page"));
    await becomes(loaded, before, after);
    await waitFor(async () => expect(await textOf(canvas)).toHaveFocus());
    await userEvent.keyboard("{Control>}z{/Control}");
    await becomes(loaded, aView, before, after);
  },
});

/** The grip beside its first tab holds it, with the menu every block has. */
export const HeldByItsGrip = meta.story({
  ...planning(around(aTable)),
  play: async ({ canvas }) => {
    await table(canvas);
    const [block] = await blocks(canvas);
    const name = (await tab(canvas, "Table")).getBoundingClientRect();
    const mouse = { pointerId: 1, pointerType: "mouse", button: 0 };
    // Over a row in its middle, which has nothing to do with where the grip goes.
    await fireEvent.pointerMove(await nameOf(canvas, mended), {
      ...mouse,
      clientX: name.left + 40,
      clientY: name.top + 120,
    });
    const grip = await canvas.findByRole("button", { name: "Move or change this block" });
    const { left, top, width, height } = grip.getBoundingClientRect();
    await expect(Math.abs(top + height / 2 - (name.top + name.height / 2))).toBeLessThan(4);
    const at = { ...mouse, clientX: left + width / 2, clientY: top + height / 2 };
    await fireEvent.pointerDown(grip, at);
    await fireEvent.pointerUp(grip, at);
    await expect(await item(/^Delete/)).toBeVisible();
    await isHeld(block!);
    await isAllBlue(block!);
  },
});

/** A tap where there is nothing to open or change leaves the caret where it was, and marks nothing. */
export const TappedBesideItsRows = meta.story({
  ...planning(around(aTable)),
  play: async ({ canvas, loaded, userEvent }) => {
    await table(canvas);
    await caretAtEnd(canvas, after);
    const [block] = await blocks(canvas);
    const { left, top, right, bottom } = block!.getBoundingClientRect();
    // Beside its name, on the line under its last row, and in a cell without a value.
    for (const [x, y] of [
      [(left + right) / 2, top + 14],
      [right - 40, bottom - 10],
    ] as const) {
      await userEvent.click(document.elementFromPoint(x, y)!);
    }
    await expect(block!.matches(".ProseMirror-selectednode, [data-marked]")).toBe(false);
    const text = await textOf(canvas);
    await expect(text.querySelector("[data-marked]")).toBeNull();
    // Whoever was writing writes on, also after a press on a row that can be dragged.
    await expect(text).toHaveFocus();
    await userEvent.keyboard(" Or April.");
    await becomes(loaded, before, aView, `${after} Or April.`);
  },
});

/** Selected words go across it: all of it is taken, as the line around it says. */
export const WordsSelectedAcrossIt = meta.story({
  ...planning(around(aTable)),
  play: async ({ canvas }) => {
    await table(canvas);
    const text = await textOf(canvas);
    text.focus();
    const [first, last] = [text.firstElementChild!, text.lastElementChild!];
    document.getSelection()!.setBaseAndExtent(first.firstChild!, 8, last.firstChild!, 8);
    const [block] = await blocks(canvas);
    await waitFor(() => expect(block).toHaveAttribute("data-marked"));
    await expect(document.getSelection()!.toString()).not.toContain(garden.title);
  },
});

/** Rows go where they are dragged in it, and the block stays. */
export const RowDraggedInAPage = meta.story({
  ...planning(around(aTable)),
  play: async ({ canvas, loaded }) => {
    await table(canvas);
    const row = (name: string) => canvas.getByRole("rowheader", { name }).closest("tr")!;
    const drag = dragging(row(mended), row(pruned), { y: 3 });
    await drag.over();
    await hasMadeRoom(row(pruned));
    drag.drop();
    await waitFor(() => expect(rowTitles(canvas).slice(0, 2)).toEqual([mended, pruned]));
    await becomes(loaded, before, aView, after);
  },
});

/** It shows in this View, and the keys go on at its name. */
export const ANewProperty = meta.story({
  ...planning(around(aTable)),
  play: async ({ canvas, loaded, userEvent }) => {
    await table(canvas);
    await userEvent.click(await canvas.findByRole("button", { name: "Add a Property" }));
    const panel = within(await screen.findByRole("dialog"));
    await userEvent.type(await panel.findByRole("textbox", { name: "Name" }), "Tools");
    await userEvent.click(panel.getByRole("button", { name: "Text" }));
    const name = await canvas.findByRole("button", { name: "Tools" });
    await waitFor(() => expect(name).toHaveFocus());
    await waitFor(() => expect(viewsNow(loaded)[0]!.shown).toHaveLength(4));
  },
});

const named = (id: string) => properties.find((each) => each.id === id)!.name;
/** Its columns are its own: one is hidden, another made wide and moved, and the Database's View stays. */
export const ColumnsChanged = meta.story({
  ...planning(around(aTable)),
  play: async ({ canvas, loaded, userEvent }) => {
    await table(canvas);
    const [first, hidden, last] = threeColumns;
    const column = (id: string) => canvas.findByRole("button", { name: named(id) });
    await userEvent.click(await column(hidden!));
    await userEvent.click(await item("Hide in this View"));
    await waitFor(() => expect(viewsNow(loaded)[0]!.shown).toEqual([first, last]));
    await waitFor(async () => expect(await column(last!)).toHaveFocus());
    await userEvent.keyboard("{Alt>}{ArrowLeft}{/Alt}");
    await waitFor(() => expect(viewsNow(loaded)[0]!.shown).toEqual([last, first]));
    await userEvent.click(await column(first!));
    (await item("Width")).focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(await item("Wide"));
    await waitFor(() => expect(viewsNow(loaded)[0]!.widths).toEqual({ [first!]: 304 }));
  },
});

const inAnItem = {
  type: "bulletList",
  content: [
    { type: "listItem", content: [line("Beds"), viewOf({ shown: threeColumns })] },
    { type: "listItem", content: [line("Paths")] },
  ],
};

/** In a list its item is what is held and moved, as by the grip; only the View is taken out. */
export const InAList = meta.story({
  ...planning(around(inAnItem)),
  play: async ({ canvas, loaded, userEvent }) => {
    await table(canvas);
    await userEvent.click(await more(canvas));
    await userEvent.click(await item(/Move down/));
    await becomes(loaded, before, "- Paths", "- Beds", "  ---", after);
    await waitFor(async () => expect(await more(canvas)).toHaveFocus());
    await userEvent.keyboard("{Escape}");
    const [listed] = (await blocks(canvas)).map((each) => each.closest<HTMLElement>("li")!);
    await isHeld(listed!);
    await userEvent.click(await more(canvas));
    await userEvent.click(await item("Remove from this Page"));
    await becomes(loaded, before, "- Paths", "- Beds", after);
  },
});

/** Copied, it is another View of the same Database, set up as this one is. */
export const CopiedAndPasted = meta.story({
  ...planning(around(viewOf({ shown: threeColumns, filters: [isDone] }))),
  play: async ({ canvas, loaded }) => {
    await table(canvas);
    await caretAtEnd(canvas, before);
    await arrow("Down");
    await isHeld((await blocks(canvas))[0]!);
    const clipboardData = new DataTransfer();
    const event = new ClipboardEvent("copy", { clipboardData, bubbles: true, cancelable: true });
    (await textOf(canvas)).dispatchEvent(event);
    await expect(clipboardData.getData("text/html")).toContain(`href="`);
    await caretAtEnd(canvas, after);
    await paste(canvas, clipboardData);
    await waitFor(() => expect(viewsNow(loaded)).toHaveLength(2));
    const [first, second] = viewsNow(loaded);
    await expect(second).toEqual(first);
  },
});

// ---------------------------------------------------------------- without its Database, and before now

const gone = (queryClient: QueryClient) => {
  const entry: TrashEntry = {
    kind: "page",
    id: garden.id,
    at: Date.now() - 86_400_000,
    by: { kind: "person" },
    pages: [garden, ...rows.map(({ page }) => page)],
  };
  queryClient.setQueryData(trashQuery.queryKey, [entry]);
  queryClient.setQueryData(pagesQuery.queryKey, [plan]);
};

/** Deleted with its rows. */
export const ADeletedDatabase = meta.story({
  ...planning(around(viewOf({ shown: threeColumns, filters: [isDone] })), { more: gone }),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText(`This View's Database, “${garden.title}”, was deleted.`),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Restore" })).toBeVisible();
  },
});

/** Once restored the View is there again as it was set up. */
export const TheDatabaseRestored = meta.story({
  ...planning(around(viewOf({ shown: threeColumns, filters: [isDone] })), { more: gone }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Restore" }));
    await table(canvas);
    await waitFor(() => expect(rowTitles(canvas)).toHaveLength(3));
  },
});

/** Nothing brings it back, and its name went with it. */
export const ADatabaseDeletedForGood = meta.story({
  ...planning(around(aTable), {
    more: (queryClient) => {
      gone(queryClient);
      queryClient.setQueryData(trashQuery.queryKey, []);
    },
  }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("This View's Database was deleted.")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Restore" })).toBeNull();
  },
});

const day = (at: number) => new Date(2026, 11, at, 9);

/** The Page at the Version of 12 December, whose View showed only what is done. */
const history = {
  ...planning(around(aTable), {
    more: (queryClient, loaded) => {
      const old = around(viewOf({ shown: [state.id, size.id, jobs.due.id], filters: [isDone] }));
      const with2 = docOf(
        viewOf({ shown: [state.id], filters: [isDone] }),
        ...around(aTable).content!,
      );
      seedHistory(queryClient, plan, server(loaded), [
        { at: day(12), content: { title: plan.title, doc: old } },
        { at: day(13), content: { title: plan.title, doc: with2 } },
        { at: day(14), content: { title: plan.title, doc: around(aTable) } },
      ]);
    },
  }),
};
async function openVersion(
  canvas: Canvas,
  userEvent: { click: (element: Element) => Promise<void> },
  /** The day it is of. */
  name: string,
): Promise<HTMLElement> {
  const [bar] = await canvas.findAllByRole("banner");
  await userEvent.click(await within(bar!).findByRole("button", { name: /^More for/ }));
  await userEvent.click(await item("History"));
  const beside = await canvas.findByRole("complementary", { name: "History" });
  await userEvent.click(within(within(beside).getByRole("region", { name })).getByRole("button"));
  return canvas.findByRole("region", { name: "An old Version" });
}

/** It is the table it was, in which what was picked is there to be read. */
export const InAnOldVersion = meta.story({
  ...history,
  globals: { viewport: { value: "wide" } },
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    const version = within(await openVersion(canvas, userEvent, "Sat, 12 Dec"));
    const then = await version.findByRole("table");
    await expect(within(then).getAllByText("Done")).toHaveLength(2);
    await expect(within(then).getByText("Given up")).toBeVisible();
    await expect(within(then).queryByRole("button")).toBeNull();
  },
});

/** The View as it was set then, with the rows there are today, and nothing in it to change. */
export const InAnOldVersionOnAPhone = meta.story({
  ...history,
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    const version = within(await openVersion(canvas, userEvent, "Sat, 12 Dec"));
    await expect(
      await version.findByText("Table, rows where State is any under Done"),
    ).toBeVisible();
    await waitFor(() => expect(version.getAllByRole("listitem")).toHaveLength(3));
    await expect(version.queryByRole("button", { name: "New row" })).toBeNull();
    await expect(
      version.queryByRole("button", { name: /^(Filter|Sort|More for the View)/ }),
    ).toBeNull();
  },
});

/** Its tabs show another View there too, and nothing in them can be changed. */
export const TabsInAnOldVersion = meta.story({
  ...planning(around(aTable), {
    more: (queryClient, loaded) =>
      seedHistory(queryClient, plan, server(loaded), [
        { at: day(12), content: { title: plan.title, doc: around(withTabs) } },
        { at: day(14), content: { title: plan.title, doc: around(aTable) } },
      ]),
  }),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    const version = within(await openVersion(canvas, userEvent, "Sat, 12 Dec"));
    await userEvent.click(await version.findByRole("tab", { name: "Done" }));
    // Beside the history it stays a table: the names of its columns, and three rows.
    await waitFor(() => expect(version.getAllByRole("row")).toHaveLength(4));
    await expect(version.queryByRole("button", { name: "Add a View" })).toBeNull();
  },
});

/** What a Formula gives stands there too, and why where one doesn't work any more. */
export const FormulasInAnOldVersionOnAPhone = meta.story({
  globals: phone,
  ...planning(around(specsShown), {
    more: (queryClient, loaded) => {
      seedPlans(queryClient, { deleted: true });
      const content = { title: plan.title, doc: around(specsShown) };
      seedHistory(queryClient, plan, server(loaded), [
        { at: day(12), content: { title: plan.title, doc: docOf(specsShown) } },
        { at: day(14), content },
      ]);
    },
  }),
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    const version = within(await openVersion(canvas, userEvent, "Sat, 12 Dec"));
    const lines = within(await version.findByRole("list", { name: "Formulas that don't work" }));
    await expect(lines.getByText("Hours of Tasks was deleted.")).toBeVisible();
    await expect(lines.queryByRole("button")).toBeNull();
  },
});
export const FormulasInAnOldVersion = FormulasInAnOldVersionOnAPhone.extend({
  globals: { viewport: { value: "wide" } },
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    const version = within(await openVersion(canvas, userEvent, "Sat, 12 Dec"));
    const then = within(await version.findByRole("table"));
    await expect(then.getAllByText("#REF!")).toHaveLength(4);
    await expect(then.getByText("50 %")).toBeVisible();
  },
});

/** Figures and bars are there as they were set then. */
export const FiguresAndBarsInAnOldVersion = meta.story({
  ...planning(around(aTable), {
    more: (queryClient, loaded) => {
      const withBar = { ...jobs.hours, bar: 8 };
      const all = { ...setup, properties: [...setup.properties, withBar] };
      const held = rows.map(({ page, values }, index) => ({
        page,
        values: { ...values, [withBar.id]: index * 2 },
      }));
      seedDatabase(queryClient, garden.id, all, held);
      const totals: ViewAttrs["totals"] = [{ property: withBar.id, total: "sum" }];
      const old = around(viewOf({ layout: "figures", totals }), viewOf({ shown: [withBar.id] }));
      seedHistory(queryClient, plan, server(loaded), [
        { at: day(12), content: { title: plan.title, doc: old } },
        { at: day(14), content: { title: plan.title, doc: around(aTable) } },
      ]);
    },
  }),
  globals: { viewport: { value: "wide" } },
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    const version = within(await openVersion(canvas, userEvent, "Sat, 12 Dec"));
    await expect(await version.findByRole("button", { name: /^132 ?Hours$/ })).toBeVisible();
    // Of the ten that show at first.
    const then = await version.findByRole("table");
    await expect(then.querySelectorAll("[data-bar='1']")).toHaveLength(6);
  },
});

/** One that was taken out since is named, without its rows. */
export const TakenOutSince = meta.story({
  ...history,
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    const version = within(await openVersion(canvas, userEvent, "Yesterday"));
    const removed = await version.findByRole("link", { name: garden.title });
    await expect(removed.closest("[data-change=removed], del")).not.toBeNull();
    await expect(version.getByRole("link", { name: `Open ${garden.title}` })).toBeVisible();
    await expect(version.getAllByRole("row")).toHaveLength(11);
  },
});

/** What Claude changed, as its chat shows it: a View is named and how it is set up is said, without its rows. */
export const ChangedByClaude = meta.story({
  parameters: { layout: "padded" },
  beforeEach: planning(docOf(line(before))).beforeEach,
  render: () => (
    <div className="max-w-xl">
      <PageChanges
        id={plan.id}
        title={plan.title}
        changes={[
          {
            type: "edited",
            format: pageFormat,
            passages: [
              {
                before: [viewOf({ shown: [state.id] })],
                after: [
                  viewOf({
                    layout: "board",
                    by: state.id,
                    shown: [jobs.who.id],
                    filters: [{ property: plans.id, test: "this-page" }],
                    sorts: [{ property: jobs.due.id, down: false }],
                  }),
                ],
              },
            ],
          },
        ]}
      />
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(await canvas.findAllByRole("link", { name: garden.title })).toHaveLength(2);
    await expect(
      canvas.getByText("Board by State, rows where Plans is this Page, sorted by Due"),
    ).toBeVisible();
    await expect(canvas.queryByRole("link", { name: mended })).toBeNull();
  },
});

// ---------------------------------------------------------------- on a phone

/** The two lists stand over the bar, and typing narrows them there too. */
export const TheDatabasesOnAPhone = meta.story({
  ...planning(docOf(line(before), line("")), { databases: [garden, kitchen, releases] }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await caretAtEnd(canvas, before);
    await userEvent.click(await canvas.findByRole("button", { name: "Add a block" }));
    const kinds = within(await canvas.findByRole("group", { name: "Add a block" }));
    await userEvent.click(kinds.getByRole("button", { name: "View of a Database" }));
    await expect(within(await databaseList()).getAllByRole("option")).toHaveLength(4);
    await expect(await textOf(canvas)).toHaveFocus();
  },
});

export const TheViewsOnAPhone = meta.story({
  ...planning(docOf(line(before), line("")), { databases: [garden, kitchen, releases] }),
  globals: phone,
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAtEnd(canvas, before);
    await userEvent.keyboard("{Enter}/view{Enter}");
    await userEvent.click(within(await databaseList()).getAllByRole("option")[0]!);
    await expect(offered(await viewList())).toHaveLength(3);
    await expect(viewsNow(loaded)).toEqual([]);
  },
});

/** Rows as a list, whose values stand under their names. */
export const ATableOnAPhone = meta.story({
  ...planning(around(aTable)),
  globals: phone,
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("link", { name: new RegExp(`^${mended}`) })).toBeVisible();
  },
});

/** A board shows a column at a time. */
export const ABoardOnAPhone = meta.story({
  ...planning(around(viewOf({ layout: "board", by: state.id, shown: [jobs.who.id, jobs.due.id] }))),
  globals: phone,
  play: async ({ canvas }) => {
    await expect(await tab(canvas, "Board")).toBeVisible();
    await expect(await canvas.findByRole("button", { name: "New row" })).toBeVisible();
  },
});

export const ItsMenuOnAPhone = meta.story({
  ...planning(around(aTable)),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    // There is no room for the way to its Database beside the "…", so it is in there.
    await userEvent.click(await more(canvas));
    await expect(await item(`Open ${garden.title}`)).toBeVisible();
    await expect(await item("Remove from this Page")).toBeVisible();
  },
});

export const ADeletedDatabaseOnAPhone = meta.story({
  ...planning(around(aTable), { more: gone }),
  globals: phone,
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: "Restore" })).toBeVisible();
  },
});

// ---------------------------------------------------------------- Formulas

const givesHours = (canvas: Canvas, words: string) =>
  waitFor(async () =>
    expect(await value(canvas, "Hours of Search in every Page")).toHaveTextContent(words),
  );

/** Formulas follow links in a Page as they do on a Database's own page. */
export const FormulasThatFollowLinks = meta.story({
  ...planning(around(specsShown), { more: (queryClient) => seedPlans(queryClient) }),
  play: async ({ canvas }) => {
    await givesHours(canvas, "15");
    await expect(await value(canvas, "Finished of Search in every Page")).toHaveTextContent("50 %");
  },
});

/** Which rows fit isn't known before the Tasks are there. */
export const AFormulaThatWaits = meta.story({
  ...planning(
    around(
      viewOf({
        database: specsPage.id,
        shown: [ofSpecs.hours.id],
        filters: [{ property: ofSpecs.finished.id, test: "filled" }],
      }),
    ),
    { more: (queryClient) => seedPlans(queryClient, {}, null) },
  ),
  play: async ({ canvas, loaded }) => {
    await expect(
      await canvas.findByText("Working out which rows fit this filter…"),
    ).toBeInTheDocument();
    seedTasks(loaded.queryClient as QueryClient, sevenTasks);
    await givesHours(canvas, "15");
    // The one without a Task has no share.
    await expect(rowTitles(canvas)).toHaveLength(3);
  },
});

/** What broke says so here too, with the way back. */
export const AFormulaBrokenElsewhere = meta.story({
  ...planning(around(specsShown), {
    more: (queryClient) => seedPlans(queryClient, { deleted: true }),
  }),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    const name = "Hours: Hours of Tasks was deleted.";
    await userEvent.click(await canvas.findByRole("button", { name }));
    await expect(await item("Restore Hours of Tasks")).toBeVisible();
  },
});

/** At midnight the rows of a View in an open Page are those of the new day. */
export const AtMidnight = meta.story({
  ...planning(
    around(
      viewOf({
        shown: [jobs.due.id],
        filters: [{ property: lateness.overdue.id, test: "ticked" }],
      }),
    ),
    {
      more: (queryClient) => {
        const all = setupOf([...properties, jobs.done, lateness.overdue], views);
        seedDatabase(queryClient, garden.id, all, rows);
      },
    },
  ),
  play: async ({ canvas, loaded }) => {
    await table(canvas);
    const yesterday = rowTitles(canvas);
    seedToday(loaded.queryClient as QueryClient, "2026-12-20");
    await waitFor(() => expect(rowTitles(canvas).length).toBeGreaterThan(yesterday.length));
    await expect(rowTitles(canvas)).toEqual(expect.arrayContaining(yesterday));
  },
});
