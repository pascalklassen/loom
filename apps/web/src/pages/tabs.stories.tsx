import { titleColumn, type PageStyle, type View } from "@loom/contract";
import { newView } from "@loom/databases";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fireEvent, screen, waitFor, within } from "storybook/test";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import {
  caretIn,
  outline,
  serverOf,
  textOf,
  writingOn,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
import { pointer } from "../../.storybook/pointer.ts";
import preview from "../../.storybook/preview.tsx";
import {
  databasePage,
  jobs,
  picked,
  seedDatabase,
  setupOf,
  tenRows,
} from "../databases/database-samples.ts";
import { useShownTabs } from "./open-sections.ts";
import {
  bullets,
  callout,
  card,
  checklist,
  columns,
  docOf,
  fold,
  heading,
  line,
  pageIds,
  samplePage,
  tabs,
} from "./page-samples.ts";
import { pagesQuery } from "./pages-query.ts";

// Tabs in a Page's text: each holds blocks of its own, and one of them shows at a time.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage(pageIds.plan, "Beds for next year", 50);
const phone = { globals: { viewport: { value: "phone" } } };

/** The Page with these blocks; `shown` are the titles of the tabs this device was left at. */
function writing(blocks: Parameters<typeof docOf>, shown: string[] = [], on = page) {
  const story = writingOn(on, docOf(...blocks));
  return {
    ...story,
    beforeEach: (context: { loaded: Loaded }) => {
      useShownTabs.setState({
        pages: shown.length > 0 ? { [page.id]: shown.map((title) => `0 ${title}`) } : {},
      });
      return story.beforeEach(context);
    },
  };
}

const becomes = (loaded: Loaded, ...expected: string[]) =>
  waitFor(() => expect(outline(serverOf(loaded, page.id).doc)).toBe(expected.join("\n")));

// ---------------------------------------------------------------- hands

const words = async (canvas: Canvas, text: string): Promise<HTMLElement> =>
  within(await textOf(canvas)).findByText(text);
const tab = (canvas: Canvas, name: string) => canvas.findByRole("tab", { name });
const names = (canvas: Canvas) =>
  canvas.getAllByRole("tab").map((each: HTMLElement) => each.textContent.trim());
const shows = (canvas: Canvas, name: string) =>
  waitFor(async () => expect(await tab(canvas, name)).toHaveAttribute("aria-selected", "true"));
const itemNamed = (name: string) => screen.findByRole("menuitem", { name: new RegExp(`^${name}`) });

const mouse = { pointerId: 1, pointerType: "mouse", button: 0 };
const middleOf = (element: Element) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { clientX: left + width / 2, clientY: top + height / 2 };
};
/** Rests the pointer on these words, and gives the grip that shows for their block. */
async function gripOf(canvas: Canvas, text: string): Promise<HTMLElement> {
  const { left, top, height } = (await words(canvas, text)).getBoundingClientRect();
  const over = { ...mouse, clientX: left + 4, clientY: top + height / 2 };
  await fireEvent.pointerMove(await textOf(canvas), over);
  return canvas.findByRole("button", { name: "Move or change this block" });
}

// ---------------------------------------------------------------- how they look

const viewOf = (asked: Partial<View>) => {
  const {
    id: _id,
    name: _name,
    position: _at,
    ...settings
  } = newView({ name: "", shown: [], ...asked }, 0, "");
  return { type: "view", attrs: { database: databasePage.id, ...settings } };
};

const garden = [
  line("What the garden needs before the frost."),
  tabs(
    [
      "Overview",
      [
        heading(1, "What is planned"),
        line("Beans go along the south fence, corn behind them."),
        checklist(["Mend the gate", true], ["Order seeds", false]),
      ],
      "🌱",
    ],
    [
      "Jobs",
      [
        line("What is left to do, and by when."),
        viewOf({
          layout: "figures",
          totals: [{ property: titleColumn, total: "count", label: "Left to do" }],
        }),
        viewOf({ shown: [jobs.due.id] }),
      ],
      "🔨",
    ],
    [
      "Notes from last year",
      [callout("💧", "Water in the evening."), bullets(["Posts"], ["Wire"])],
    ],
  ),
  line("The rest can wait until March."),
];

/** The Page with the Database that its Views show. */
function withJobs(story: ReturnType<typeof writing>, on = page) {
  return {
    ...story,
    beforeEach: (context: { loaded: Loaded }) => {
      const undo = story.beforeEach(context);
      const queryClient = context.loaded.queryClient as QueryClient;
      queryClient.setQueryData(pagesQuery.queryKey, [
        on,
        databasePage,
        ...tenRows.map((row) => row.page),
      ]);
      const setup = setupOf([picked.state, jobs.due, jobs.hours], [{ name: "All" }]);
      seedDatabase(queryClient, databasePage.id, setup, tenRows.slice(0, 4));
      return undo;
    },
  };
}

/** One shows, in a frame of its own, on a Page without any style. */
export const TabsOnAPage = meta.story({
  ...withJobs(writing(garden)),
  play: async ({ canvas }) => {
    await shows(canvas, "Overview");
    await expect(await words(canvas, "Mend the gate")).toBeVisible();
    await expect(await words(canvas, "What is left to do, and by when.")).not.toBeVisible();
    await expect(canvas.getByRole("tabpanel", { name: "Overview" })).toBeVisible();
  },
});

/** A tab holds Views of a Database as the Page does. */
export const ATabWithViews = meta.story({
  ...withJobs(writing(garden, ["Jobs"])),
  play: async ({ canvas }) => {
    await shows(canvas, "Jobs");
    await expect(await words(canvas, "Left to do")).toBeVisible();
  },
});

const many = [
  tabs(
    ...["January", "February", "March and all that comes with it", "April", "May", "June"].map(
      (month): [string, ReturnType<typeof line>[]] => [month, [line(`What ${month} brings.`)]],
    ),
  ),
];
/** Names that don't fit in one row go on in the next. */
export const ManyTabsOnAPhone = meta.story({
  ...writing(many),
  ...phone,
  play: async ({ canvas }) => {
    await shows(canvas, "January");
    const main = canvas.getByRole("main");
    await expect(main.scrollWidth).toBe(main.clientWidth);
  },
});

/** Tabs in a tab, and columns and a section too: only the outer ones have a frame. */
export const TabsInATab = meta.story({
  ...writing(
    [
      tabs(
        [
          "Beds",
          [
            line("Each bed has its own."),
            tabs(["North", [line("Peas")]], ["South", [line("Beans")]]),
            columns([line("Compost")], [line("Straw")]),
            fold("Costs", line("The fence")),
          ],
        ],
        ["Paths", [line("Gravel")]],
      ),
    ],
    ["South"],
  ),
  play: async ({ canvas, userEvent }) => {
    await shows(canvas, "Beds");
    await shows(canvas, "South");
    await expect(await words(canvas, "Peas")).not.toBeVisible();
    await userEvent.click(await tab(canvas, "Paths"));
    await userEvent.click(await tab(canvas, "Beds"));
    await shows(canvas, "South");
  },
});

/** A card in a tab is a box in it. Tabs in a card have no frame of their own. */
export const TabsAndCards = meta.story({
  ...writing([
    tabs(["Beds", [line("Two of them."), card("green", line("Beans"))]], ["Paths", [line("")]]),
    card("blue", line("The garden"), tabs(["North", [line("Peas")]], ["South", [line("Corn")]])),
  ]),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await tab(canvas, "South"));
    await shows(canvas, "South");
    await shows(canvas, "Beds");
    const inCard = (await tab(canvas, "South")).closest(".tabs-block")!;
    await expect(getComputedStyle(inCard).borderTopWidth).toBe("0px");
  },
});

const cards: PageStyle = {
  colour: { main: "#3d7ea6", tint: "soft" },
  cards: {
    on: ["columns", "folds", "views"],
    fill: "plain",
    edge: "thin",
    corners: 14,
    spacing: "normal",
  },
};
const styledPage = { ...page, style: cards };
/** On a Page with cards they look like those, and what is in them has no card again. */
export const TabsOnAPageWithCards = meta.story({
  ...withJobs(
    writing([...garden, columns([line("Compost")], [line("Straw")])], ["Jobs"], styledPage),
    styledPage,
  ),
  play: ({ canvas }) => shows(canvas, "Jobs"),
});

const three = [
  line("Top"),
  tabs(["Beds", [line("Beans"), line("Peas")]], ["Paths", [line("Gravel")]], ["Fence", [line("")]]),
  line("End"),
];

/** Nothing in it yet: it says what it is for. */
export const AnEmptyTab = meta.story({
  ...writing(three, ["Fence"]),
  play: ({ canvas }) => shows(canvas, "Fence"),
});

// ---------------------------------------------------------------- making and showing them

/** "/tabs" makes three, with the caret in the first. Backspace takes them away while they are empty. */
export const MakingTabs = meta.story({
  ...writing([line("Top"), line("")]),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    text.focus();
    document.getSelection()!.collapse(text.lastElementChild, 0);
    await userEvent.keyboard("/tabs{Enter}");
    await becomes(loaded, "Top", "[Tab 1]", "", "[Tab 2]", "", "[Tab 3]", "", "");
    await userEvent.keyboard("{Backspace}");
    await becomes(loaded, "Top", "");
    await userEvent.keyboard("/tabs{Enter}Beans{Enter}Peas");
    await becomes(loaded, "Top", "[Tab 1]", "  Beans", "  Peas", "[Tab 2]", "", "[Tab 3]", "", "");
    // Nothing goes out of a tab that has words.
    caretIn(await words(canvas, "Beans"), 0);
    await userEvent.keyboard("{Backspace}");
    await becomes(loaded, "Top", "[Tab 1]", "  Beans", "  Peas", "[Tab 2]", "", "[Tab 3]", "", "");
  },
});

/** A press shows a tab. That is no change to the Page, and this device keeps it. */
export const ShowingATab = meta.story({
  ...writing(three),
  play: async ({ canvas, loaded, userEvent }) => {
    const { doc } = serverOf(loaded, page.id);
    await userEvent.click(await words(canvas, "Beans"));
    await userEvent.click(await tab(canvas, "Paths"));
    await shows(canvas, "Paths");
    await expect(await words(canvas, "Gravel")).toBeVisible();
    await expect(await words(canvas, "Beans")).not.toBeVisible();
    await expect(useShownTabs.getState().pages[page.id]).toEqual(["0 Paths"]);
    await expect(serverOf(loaded, page.id).doc).toBe(doc);
    // The caret came along.
    await userEvent.keyboard("Old ");
    await becomes(
      loaded,
      "Top",
      "[Beds]",
      "  Beans",
      "  Peas",
      "[Paths]",
      "  Old Gravel",
      "[Fence]",
      "",
      "End",
    );
  },
});

/** The arrows go from one to the next, and down into its text. */
export const ShowingATabWithTheKeys = meta.story({
  ...writing(three),
  play: async ({ canvas, userEvent }) => {
    (await tab(canvas, "Beds")).focus();
    await userEvent.keyboard("{ArrowRight}");
    await shows(canvas, "Paths");
    await expect(await tab(canvas, "Paths")).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    await expect(await textOf(canvas)).toHaveFocus();
    await waitFor(() => expect(document.getSelection()!.focusNode!.textContent).toBe("Gravel"));
    // From the text the block is marked with Esc, and Tab goes to its names.
    await userEvent.keyboard("{Escape}{ArrowUp}{Tab}");
    await expect(await tab(canvas, "Paths")).toHaveFocus();
  },
});

/** Find in Page shows the tab that a match is in. */
export const FoundInATab = meta.story({
  decorators: [withKeyboardShortcuts],
  ...writing(three),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await words(canvas, "Top"));
    await userEvent.keyboard("{Control>}f{/Control}");
    await userEvent.type(await screen.findByRole("textbox", { name: "Find in Page" }), "gravel");
    await shows(canvas, "Paths");
    await expect(await words(canvas, "Gravel")).toBeVisible();
  },
});

// ---------------------------------------------------------------- changing them

/** "+" adds one at the end and asks for its name, and then its text is written. */
export const AddingATab = meta.story({
  ...writing(three),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Add a tab" }));
    const name = await screen.findByRole("textbox", { name: "Name" });
    await expect(name).toHaveValue("Tab 4");
    await waitFor(() => expect(name).toHaveFocus());
    await userEvent.keyboard("Seeds{Enter}");
    await shows(canvas, "Seeds");
    await waitFor(async () => expect(await textOf(canvas)).toHaveFocus());
    await userEvent.keyboard("Corn");
    await becomes(
      loaded,
      "Top",
      "[Beds]",
      "  Beans",
      "  Peas",
      "[Paths]",
      "  Gravel",
      "[Fence]",
      "",
      "[Seeds]",
      "  Corn",
      "End",
    );
  },
});

/** A press on the one that shows opens its menu. */
export const TheMenuOfATab = meta.story({
  ...writing(three),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await tab(canvas, "Beds"));
    await expect((await screen.findAllByRole("menuitem")).map((each) => each.textContent)).toEqual([
      "Rename",
      "Add an icon",
      "Copy link",
      expect.stringMatching(/^Move left/),
      expect.stringMatching(/^Move right/),
      "Delete",
    ]);
    await expect(await itemNamed("Move left")).toHaveAttribute("aria-disabled", "true");
  },
});

export const RenamingATab = meta.story({
  ...writing(three),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await tab(canvas, "Beds"));
    await userEvent.click(await itemNamed("Rename"));
    const name = await screen.findByRole("textbox", { name: "Name" });
    await userEvent.clear(name);
    await userEvent.type(name, "Rows{Enter}");
    await shows(canvas, "Rows");
    await waitFor(async () => expect(await tab(canvas, "Rows")).toHaveFocus());
  },
});

export const AnIconForATab = meta.story({
  ...writing(three),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await tab(canvas, "Beds"));
    await userEvent.click(await itemNamed("Add an icon"));
    await userEvent.type(await screen.findByRole("textbox", { name: "Search icons" }), "seedling");
    await userEvent.click(await screen.findByRole("button", { name: "seedling garden plant" }));
    await waitFor(async () => expect(names(canvas)[0]).toBe("🌱Beds"));
    await waitFor(() =>
      expect(serverOf(loaded, page.id).doc.child(1).child(0).attrs["icon"]).toBe("🌱"),
    );
  },
});

/** Alt with an arrow puts a tab in another place, and so does its menu. */
export const PuttingTabsInOrder = meta.story({
  ...writing(three),
  play: async ({ canvas, userEvent }) => {
    (await tab(canvas, "Beds")).focus();
    await userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}");
    await waitFor(() => expect(names(canvas)).toEqual(["Paths", "Beds", "Fence"]));
    await shows(canvas, "Beds");
    await expect(await tab(canvas, "Beds")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await userEvent.click(await itemNamed("Move left"));
    await waitFor(() => expect(names(canvas)).toEqual(["Beds", "Paths", "Fence"]));
  },
});

export const DraggingATab = meta.story({
  ...writing(three),
  play: async ({ canvas }) => {
    const [beds, fence] = [await tab(canvas, "Beds"), await tab(canvas, "Fence")];
    const start = middleOf(beds);
    pointer("pointerdown", beds, start);
    pointer("pointermove", beds, { ...start, clientX: start.clientX + 10 });
    const { right, top } = fence.getBoundingClientRect();
    const end = { clientX: right - 3, clientY: top + 8 };
    pointer("pointermove", fence, end);
    pointer("pointermove", fence, end);
    pointer("pointerup", fence, end);
    await waitFor(() => expect(names(canvas)).toEqual(["Paths", "Fence", "Beds"]));
    await shows(canvas, "Beds");
  },
});

/** The one before it shows then; the last one takes the block along. Undo brings each back. */
export const DeletingTabs = meta.story({
  ...writing(
    [line("Top"), tabs(["Beds", [line("Beans")]], ["Paths", [line("Gravel")]])],
    ["Paths"],
  ),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await tab(canvas, "Paths"));
    await userEvent.click(await itemNamed("Delete"));
    await shows(canvas, "Beds");
    await becomes(loaded, "Top", "[Beds]", "  Beans");
    await userEvent.click(await tab(canvas, "Beds"));
    await userEvent.click(await itemNamed("Delete"));
    await becomes(loaded, "Top");
    (await textOf(canvas)).focus();
    await userEvent.keyboard("{Control>}zz{/Control}");
    await becomes(loaded, "Top", "[Beds]", "  Beans", "[Paths]", "  Gravel");
  },
});

/** A block that is dragged onto a tab's name goes into that tab, which shows as the drag rests there. */
export const DraggedIntoATab = meta.story({
  ...writing(three),
  play: async ({ canvas, loaded }) => {
    const grip = await gripOf(canvas, "Peas");
    await fireEvent.pointerDown(grip, { ...mouse, ...middleOf(grip) });
    const name = middleOf(await tab(canvas, "Paths"));
    for (const by of [4, 0]) {
      await fireEvent.pointerMove(grip, { ...mouse, ...name, clientX: name.clientX + by });
    }
    await shows(canvas, "Paths");
    const { left, top } = (await words(canvas, "Gravel")).getBoundingClientRect();
    await fireEvent.pointerMove(grip, { ...mouse, clientX: left + 8, clientY: top + 2 });
    await waitFor(() => expect(document.querySelector("[data-slot=landing]")).not.toBeNull());
    await fireEvent.pointerUp(grip, mouse);
    await becomes(
      loaded,
      "Top",
      "[Beds]",
      "  Beans",
      "[Paths]",
      "  Peas",
      "  Gravel",
      "[Fence]",
      "",
      "End",
    );
    await shows(canvas, "Paths");
  },
});

/** On a locked Page the tabs are there to be read, and nothing changes them. */
export const TabsOnALockedPage = meta.story({
  ...writing(three, [], { ...page, locked: true }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("tab", { name: "Paths" }));
    await shows(canvas, "Paths");
    await expect(canvas.queryByRole("button", { name: "Add a tab" })).toBeNull();
    await userEvent.click(await tab(canvas, "Paths"));
    await expect(screen.queryByRole("menu")).toBeNull();
  },
});
