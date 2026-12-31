import { settling } from "@loom/ui/lib/motion";
import { titleColumn, type View } from "@loom/contract";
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
import preview from "../../.storybook/preview.tsx";
import {
  databasePage,
  jobs,
  picked,
  seedDatabase,
  setupOf,
  tenRows,
} from "../databases/database-samples.ts";
import { useOpenSections } from "./open-sections.ts";
import {
  bullets,
  callout,
  card,
  columns,
  docOf,
  fold,
  foldingHeading,
  heading,
  line,
  pageIds,
  samplePage,
  table,
  wideColumns,
} from "./page-samples.ts";
import { pagesQuery } from "./pages-query.ts";

// What puts a Page's text in parts: sections that fold, and columns side by side.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage(pageIds.plan, "Beds for next year", 50);
const widePage = { ...page, wide: true };
const phone = { globals: { viewport: { value: "phone" } } };

/** The Page with these blocks; `open` are the titles of the sections this device left open. */
function writing(blocks: Parameters<typeof docOf>, open: string[] = [], on = page) {
  const story = writingOn(on, docOf(...blocks));
  return {
    ...story,
    beforeEach: (context: { loaded: Loaded }) => {
      useOpenSections.setState({
        pages: open.length > 0 ? { [page.id]: open.map((title) => `0 ${title}`) } : {},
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
const section = (canvas: Canvas, name: string) => canvas.findByRole("button", { name });
const isOpen = async (canvas: Canvas, name: string, open: boolean) =>
  waitFor(async () =>
    expect(await section(canvas, name)).toHaveAttribute("aria-expanded", String(open)),
  );
const caretBehind = async (canvas: Canvas, text: string) =>
  caretIn(await words(canvas, text), text.length);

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
async function openMenu(canvas: Canvas, text: string): Promise<HTMLElement> {
  const grip = await gripOf(canvas, text);
  await fireEvent.pointerDown(grip, { ...mouse, ...middleOf(grip) });
  await fireEvent.pointerUp(grip, { ...mouse, ...middleOf(grip) });
  return screen.findByRole("menu");
}
/** Drags the block of these words to just above others. */
async function dragOver(canvas: Canvas, text: string, target: string): Promise<void> {
  const grip = await gripOf(canvas, text);
  const { left, top } = (await words(canvas, target)).getBoundingClientRect();
  await fireEvent.pointerDown(grip, { ...mouse, ...middleOf(grip) });
  for (const by of [20, 0]) {
    await fireEvent.pointerMove(grip, { ...mouse, clientX: left + 8 + by, clientY: top + 2 });
  }
  const landing = await waitFor(() => {
    const found = document.querySelector<HTMLElement>("[data-slot=landing]");
    if (!found) throw new Error("It lands nowhere");
    return found;
  });
  // The line is as wide as where it lands.
  await expect(Math.round(landing.getBoundingClientRect().left)).toBe(Math.round(left));
  await fireEvent.pointerUp(grip, mouse);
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
const overview = writing(
  [
    heading(1, "Before the frost"),
    line("What is left to do, and what it takes."),
    columns(
      [
        heading(2, "Still open"),
        viewOf({
          layout: "figures",
          totals: [{ property: titleColumn, total: "count", label: "Left to do" }],
        }),
      ],
      [heading(2, "By when"), viewOf({ shown: [jobs.due.id] })],
    ),
    fold("What we said in May", line("Beans go along the fence, peas behind them.")),
    fold(
      "What it costs",
      line("The fence is the largest part of it."),
      bullets(["Posts"], ["Wire"]),
      fold("What was paid last year", line("Less.")),
    ),
    columns(
      [callout("🌱", "Sow the beans in May.")],
      [line("Peas can go out in April.")],
      [line("Squash waits until the nights are warm.")],
    ),
    line("The rest waits until March."),
  ],
  ["What it costs"],
);
/** With a Database there, for the Views in the text. */
const withJobs = (story: ReturnType<typeof writing>, on = page) => ({
  ...story,
  beforeEach: (context: { loaded: Loaded }) => {
    const undo = story.beforeEach(context);
    const queryClient = context.loaded.queryClient as QueryClient;
    queryClient.setQueryData(pagesQuery.queryKey, [
      on,
      databasePage,
      ...tenRows.map((row) => row.page),
    ]);
    const setup = setupOf([picked.state, jobs.who, jobs.due, jobs.hours], [{ name: "All jobs" }]);
    seedDatabase(queryClient, databasePage.id, setup, tenRows.slice(0, 5));
    return undo;
  },
});
const overviewed = withJobs(overview);

/** One section shut, one open with another in it, and columns with Views of a Database. */
export const SectionsAndColumns = meta.story({
  ...overviewed,
  play: async ({ canvas }) => {
    await isOpen(canvas, "What we said in May", false);
    await isOpen(canvas, "What it costs", true);
    await expect(
      await words(canvas, "Beans go along the fence, peas behind them."),
    ).not.toBeVisible();
    await expect(await words(canvas, "Posts")).toBeVisible();
    const [left, right] = [await words(canvas, "Still open"), await words(canvas, "By when")];
    await expect(left.getBoundingClientRect().top).toBe(right.getBoundingClientRect().top);
  },
});

/** On a phone columns stand one under the other, and a section's sign is as large as a thumb. */
export const SectionsAndColumnsOnAPhone = meta.story({
  ...overviewed,
  ...phone,
  play: async ({ canvas }) => {
    const [left, right] = [await words(canvas, "Still open"), await words(canvas, "By when")];
    await expect(left.getBoundingClientRect().left).toBe(right.getBoundingClientRect().left);
    const { width, height } = (await section(canvas, "What it costs")).getBoundingClientRect();
    await expect([width, height]).toEqual([44, 44]);
    const main = canvas.getByRole("main");
    await expect(main.scrollWidth).toBe(main.clientWidth);
  },
});

const totalled = () =>
  viewOf({
    shown: [jobs.hours.id],
    totals: [{ property: jobs.hours.id, total: "sum", label: "Left" }],
  });

/** Tables with totals, on the Page, in a section and in columns: each first row is right under the names. */
export const TablesWithTotals = meta.story({
  ...withJobs(
    writing(
      [
        line("What is left to do."),
        totalled(),
        fold("By hours", totalled()),
        columns([totalled()], [line("The fence takes the longest.")]),
      ],
      ["By hours"],
      widePage,
    ),
    widePage,
  ),
  // Each column has room for a table, not only for a list.
  globals: { viewport: { value: "wide" } },
  play: async ({ canvas }) => {
    const tables = await waitFor(async () => {
      const found = [...(await textOf(canvas)).querySelectorAll("table")];
      await expect(found).toHaveLength(3);
      return found;
    });
    for (const each of tables) {
      const names = each.closest('[role="region"]')!.previousElementSibling!;
      const [first] = each.tBodies[0]!.rows;
      await expect(first!.getBoundingClientRect().top).toBeCloseTo(
        names.getBoundingClientRect().bottom,
        0,
      );
    }
  },
});

// ---------------------------------------------------------------- sections

/** Its sign opens and shuts it. That is no change to the Page, and this device keeps it. */
export const OpeningASection = meta.story({
  ...writing([line("Top"), fold("Costs", line("The fence")), fold("Costs", line("The gate"))]),
  play: async ({ canvas, loaded, userEvent }) => {
    const [first, second] = await canvas.findAllByRole("button", { name: "Costs" });
    const version = serverOf(loaded, page.id).doc;
    await userEvent.click(second!);
    await expect(second).toHaveAttribute("aria-expanded", "true");
    await expect(first).toHaveAttribute("aria-expanded", "false");
    await expect(await words(canvas, "The gate")).toBeVisible();
    await expect(useOpenSections.getState().pages[page.id]).toEqual(["1 Costs"]);
    // Shut with the caret in it, the caret goes to its title.
    await caretBehind(canvas, "The gate");
    await userEvent.click(second!);
    await expect(second).toHaveAttribute("aria-expanded", "false");
    await waitFor(() =>
      expect(document.getSelection()!.focusNode!.parentElement).toHaveClass("fold-title"),
    );
    await expect(useOpenSections.getState().pages).toEqual({});
    await expect(serverOf(loaded, page.id).doc).toBe(version);
  },
});

const costs = writing([line("Top"), fold("Costs", line("The fence")), line("Below")]);

/** What is in it stays in sight while the room it had closes; to the Page it is shut at once. */
export const ASectionMovesAsItFolds = meta.story({
  ...costs,
  parameters: { ...costs.parameters, moves: true },
  play: async ({ canvas, userEvent }) => {
    const sign = await canvas.findByRole("button", { name: "Costs" });
    const below = await words(canvas, "Below");
    const shut = below.getBoundingClientRect().top;
    await userEvent.click(sign);
    const fence = await words(canvas, "The fence");
    await expect(fence).toBeVisible();
    await settling(await textOf(canvas));
    const open = below.getBoundingClientRect().top;
    await expect(open).toBeGreaterThan(shut + 20);
    await userEvent.click(sign);
    await expect(sign).toHaveAttribute("aria-expanded", "false");
    await expect(fence).toBeVisible();
    await waitFor(() => expect(fence).not.toBeVisible());
    await expect(below.getBoundingClientRect().top).toBe(shut);
  },
});

/** Made with "/", it is open, and Enter goes on from its title into it. */
export const MakingASection = meta.story({
  ...writing([line("Top"), line("")]),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    text.focus();
    document.getSelection()!.collapse(text.lastElementChild, 0);
    await userEvent.keyboard("/fold{Enter}");
    await isOpen(canvas, "Untitled section", true);
    await userEvent.keyboard("Costs{Enter}The fence{Enter}- Posts{Enter}Wire");
    await becomes(loaded, "Top", "▸ Costs", "  The fence", "  - Posts", "  - Wire");
    // Out of the list, and then out of the section.
    await userEvent.keyboard("{Enter}{Enter}{Enter}Below");
    await becomes(loaded, "Top", "▸ Costs", "  The fence", "  - Posts", "  - Wire", "Below");
  },
});

const titleNamed = async (canvas: Canvas, name: string) =>
  within(await textOf(canvas)).findByRole("heading", { name });

const folding = writing(
  [
    line("What the garden needs before the frost."),
    foldingHeading(1, "The north bed", line("It gets the least sun."), bullets(["Kale"], ["Leek"])),
    foldingHeading(
      2,
      "What it costs",
      line("The fence is the largest part of it."),
      foldingHeading(3, "Last year", line("Less.")),
      fold("Receipts", line("In the green folder.")),
    ),
    heading(2, "Beside one that doesn't fold"),
    line("The rest waits until March."),
    foldingHeading(3, "", line("")),
  ],
  ["What it costs"],
);

/** A section's title can be as large as a heading, open or shut. */
export const HeadingsThatFold = meta.story({
  ...folding,
  play: async ({ canvas }) => {
    await isOpen(canvas, "The north bed", false);
    await isOpen(canvas, "What it costs", true);
    await expect(await titleNamed(canvas, "The north bed")).toHaveAttribute("aria-level", "2");
    await expect(await titleNamed(canvas, "Last year")).toBeVisible();
    // Each sign stands in the middle of its title's line.
    for (const name of ["The north bed", "What it costs", "Last year"]) {
      const { top, bottom } = (await titleNamed(canvas, name)).getBoundingClientRect();
      const sign = middleOf(await section(canvas, name));
      await expect(Math.abs(sign.clientY - (top + bottom) / 2)).toBeLessThan(1.5);
    }
  },
});

export const HeadingsThatFoldOnAPhone = meta.story({
  ...folding,
  ...phone,
  play: async ({ canvas }) => {
    const { width, height } = (await section(canvas, "The north bed")).getBoundingClientRect();
    await expect([width, height]).toEqual([44, 44]);
  },
});

/** "Turn into" makes a heading fold what is under it, up to the next one. */
export const AHeadingMadeToFold = meta.story({
  ...writing([
    heading(1, "Costs"),
    line("The fence"),
    heading(2, "Wood"),
    line("Posts"),
    heading(1, "Dates"),
  ]),
  play: async ({ canvas, loaded, userEvent }) => {
    await openMenu(canvas, "Costs");
    await userEvent.keyboard("{ArrowDown}{ArrowRight}");
    await userEvent.click(await screen.findByRole("menuitem", { name: "Large folding heading" }));
    await becomes(loaded, "▸ # Costs", "  The fence", "  ## Wood", "  Posts", "# Dates");
    await expect(await titleNamed(canvas, "Costs")).toBeVisible();
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  },
});

/** Before the first letter of its title Backspace makes it a plain heading again. */
export const AFoldingHeadingMadePlain = meta.story({
  ...writing([
    foldingHeading(1, "Costs", line("The fence"), heading(2, "Wood")),
    heading(1, "Dates"),
  ]),
  play: async ({ canvas, loaded, userEvent }) => {
    caretIn(await words(canvas, "Costs"), 0);
    await userEvent.keyboard("{Backspace}");
    await becomes(loaded, "# Costs", "The fence", "## Wood", "# Dates");
  },
});

/** "# " at the start of a section's title makes that a heading, and the section stays as open as it was. */
export const ATitleMadeAHeading = meta.story({
  ...writing([fold("Costs", line("The fence")), line("End")], ["Costs"]),
  play: async ({ canvas, loaded, userEvent }) => {
    caretIn(await words(canvas, "Costs"), 0);
    await userEvent.keyboard("# ");
    await becomes(loaded, "▸ # Costs", "  The fence", "End");
    await expect(await titleNamed(canvas, "Costs")).toBeVisible();
    await isOpen(canvas, "Costs", true);
  },
});

/** Without a title it says so, and without a word in it there is a line to write in. */
export const AnUntitledSection = meta.story({
  ...writing([line("Top"), fold("", line(""))], [""]),
  play: async ({ canvas }) => {
    await isOpen(canvas, "Untitled section", true);
  },
});

/** Enter behind the title of one that is shut goes on below it. Backspace before a title takes the section away, not what is in it. */
export const TheEdgesOfASection = meta.story({
  ...writing([fold("Costs", line("The fence"), line("The gate")), line("End")]),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretBehind(canvas, "Costs");
    await userEvent.keyboard("{Enter}Next");
    await becomes(loaded, "▸ Costs", "  The fence", "  The gate", "Next", "End");
    await isOpen(canvas, "Costs", false);
    await userEvent.keyboard("{Backspace>5/}");
    await becomes(loaded, "▸ Costs", "  The fence", "  The gate", "End");
    await isOpen(canvas, "Costs", false);
    // What doesn't show is not pulled up into the title.
    await userEvent.keyboard("{Delete} of it");
    await becomes(loaded, "▸ Costs of it", "  The fence", "  The gate", "End");
    await userEvent.click(await section(canvas, "Costs of it"));
    caretIn(await words(canvas, "The fence"), 0);
    await userEvent.keyboard("{Backspace}: ");
    await becomes(loaded, "▸ Costs of it: The fence", "  The gate", "End");
    caretIn(await words(canvas, "The gate"), 0);
    await userEvent.keyboard("{Backspace}, ");
    await becomes(loaded, "▸ Costs of it: The fence, The gate", "", "End");
    caretIn(await words(canvas, "Costs of it: The fence, The gate"), 0);
    await userEvent.keyboard("{Backspace}");
    await becomes(loaded, "Costs of it: The fence, The gate", "", "End");
  },
});

/** Selected lines become a section with "Turn into", and it becomes text again. */
export const TurnedIntoASection = meta.story({
  ...writing([line("Costs"), bullets(["Posts"], ["Wire"]), line("End")]),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretBehind(canvas, "Costs");
    await userEvent.keyboard("{Escape}{Shift>}{ArrowDown}{/Shift}");
    await openMenu(canvas, "Posts");
    await userEvent.keyboard("{ArrowDown}{ArrowRight}");
    await userEvent.click(await screen.findByRole("menuitem", { name: "Folding section" }));
    await becomes(loaded, "▸ Costs", "  - Posts", "  - Wire", "End");
    await openMenu(canvas, "Costs");
    await userEvent.keyboard("{ArrowDown}{ArrowRight}");
    await userEvent.click(await screen.findByRole("menuitem", { name: "Text" }));
    await becomes(loaded, "Costs", "- Posts", "- Wire", "End");
  },
});

/** Find in Page opens the section that has the words. */
export const FoundInASection = meta.story({
  decorators: [withKeyboardShortcuts],
  ...writing([line("Top"), fold("Costs", fold("Last year", line("Eleven posts"))), line("End")]),
  play: async ({ canvas, userEvent }) => {
    await expect(await words(canvas, "Eleven posts")).not.toBeVisible();
    await userEvent.click(await words(canvas, "Top"));
    await userEvent.keyboard("{Control>}f{/Control}");
    await userEvent.type(await screen.findByRole("textbox", { name: "Find in Page" }), "eleven");
    await waitFor(async () => expect(await words(canvas, "Eleven posts")).toBeVisible());
    await isOpen(canvas, "Costs", true);
    await isOpen(canvas, "Last year", true);
  },
});

// ---------------------------------------------------------------- columns

/** "/2" makes them, with the caret in the first. An empty one goes with Backspace. */
export const MakingColumns = meta.story({
  ...writing([line("Top"), line("")]),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    text.focus();
    document.getSelection()!.collapse(text.lastElementChild, 0);
    await userEvent.keyboard("/col{Enter}Left{Enter}More");
    await becomes(loaded, "Top", "| Left", "  More", "|", "");
    const [, second] = text.querySelectorAll("[data-column]");
    text.focus();
    document.getSelection()!.collapse(second!.firstChild, 0);
    await userEvent.keyboard("Right");
    await becomes(loaded, "Top", "| Left", "  More", "| Right", "");
    // Nothing goes out of a column that has words.
    caretIn(await words(canvas, "Right"), 0);
    await userEvent.keyboard("{Backspace}{Delete>5/}{Backspace}");
    await becomes(loaded, "Top", "Left", "More", "");
  },
});

const threeParts = [
  line("Top"),
  columns([line("Beans"), line("Peas")], [line("Compost")]),
  line("End"),
];

/** The menu of a block in a column has what is done to the columns. */
export const TheColumnsMenu = meta.story({
  ...writing(threeParts),
  play: async ({ canvas, loaded, userEvent }) => {
    let menu = await openMenu(canvas, "Compost");
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Add a column" }));
    await becomes(loaded, "Top", "| Beans", "  Peas", "| Compost", "|", "End");
    menu = await openMenu(canvas, "Beans");
    await expect(within(menu).getByRole("menuitem", { name: /^Add a column/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Stack the columns" }));
    await becomes(loaded, "Top", "Beans", "Peas", "Compost", "End");
  },
});

const wide = [
  heading(1, "Before the frost"),
  wideColumns(
    [3, 9],
    [heading(2, "Shortcuts"), bullets(["Beds"], ["Seeds"], ["Tools"])],
    [
      heading(2, "What is due"),
      line("Beans go along the fence, peas behind them, and the squash waits until May."),
      table(["Bed", "By"], ["Beans", "May"], ["Peas", "April"]),
    ],
  ),
  line("End"),
];
const widthsKept = (loaded: Loaded) =>
  serverOf(loaded, page.id).doc.children.find(({ type }) => type.name === "columns")!.attrs[
    "widths"
  ] as number[] | null;
const shares = (text: HTMLElement) => {
  const all = [...text.querySelectorAll("[data-column]")].map(
    (column) => column.getBoundingClientRect().width,
  );
  const room = all.reduce((sum, width) => sum + width, 0);
  return all.map((width) => Math.round((width / room) * 1200) / 100);
};
const edgesOf = (text: HTMLElement) => [...text.querySelectorAll<HTMLElement>(".column-edge")];

/** Columns can have widths of their own. */
export const WideAndNarrowColumns = meta.story({
  ...writing(wide),
  play: async ({ canvas }) => {
    await words(canvas, "Shortcuts");
    await expect(shares(await textOf(canvas))).toEqual([3, 9]);
  },
});

/** On a phone they stand one under the other, with no edge between them. */
export const WideAndNarrowColumnsOnAPhone = meta.story({
  ...writing(wide),
  ...phone,
  play: async ({ canvas }) => {
    const [left, right] = [await words(canvas, "Shortcuts"), await words(canvas, "What is due")];
    await expect(left.getBoundingClientRect().left).toBe(right.getBoundingClientRect().left);
    await expect(edgesOf(await textOf(canvas))[0]).not.toBeVisible();
  },
});

/** The edge between two goes along with the pointer, and stays at the nearest fixed point. Esc lets go of it, and a double-click makes them equal. */
export const AColumnsEdgeIsDragged = meta.story({
  ...writing(threeParts),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretBehind(canvas, "Beans");
    const text = await textOf(canvas);
    const [edge] = edgesOf(text);
    // The pointer is not a real one, which could be held.
    edge!.setPointerCapture = () => {};
    const [left, right] = [...text.querySelectorAll("[data-column]")].map((column) =>
      column.getBoundingClientRect(),
    );
    const part = left!.width / 6;
    const { clientX: middle, clientY } = middleOf(edge!);
    // It is in the gap between the two.
    await expect(middle).toBeGreaterThan(left!.right);
    await expect(middle).toBeLessThan(right!.left);
    const at = (parts: number) => ({ ...mouse, clientX: middle + parts * part, clientY });

    await fireEvent.pointerDown(edge!, at(0));
    await fireEvent.pointerMove(edge!, at(0.4));
    await expect(shares(text)).toEqual([6.4, 5.6]);
    await fireEvent.pointerMove(edge!, at(1.8));
    await expect(shares(text)).toEqual([7.8, 4.2]);
    await fireEvent.pointerMove(edge!, at(9));
    await expect(shares(text)).toEqual([10, 2]);
    await userEvent.keyboard("{Escape}");
    await expect(shares(text)).toEqual([6, 6]);
    await fireEvent.pointerUp(edge!, at(9));

    await fireEvent.pointerDown(edge!, at(0));
    await fireEvent.pointerMove(edge!, at(-3.2));
    await expect(widthsKept(loaded)).toBeNull();
    await fireEvent.pointerUp(edge!, at(-3.2));
    await waitFor(() => expect(widthsKept(loaded)).toEqual([3, 9]));
    // The edge went along.
    await expect(middleOf(edge!).clientX).toBeCloseTo(middle - 3 * part, 0);

    // One change of its own, and the caret is where it was.
    await userEvent.keyboard("{Control>}z{/Control}");
    await waitFor(() => expect(widthsKept(loaded)).toBeNull());
    await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
    await waitFor(() => expect(widthsKept(loaded)).toEqual([3, 9]));
    await userEvent.keyboard("!");
    await becomes(loaded, "Top", "| Beans!", "  Peas", "| Compost", "End");
    await fireEvent.dblClick(edge!);
    await waitFor(() => expect(widthsKept(loaded)).toBeNull());
    await expect(shares(text)).toEqual([6, 6]);
  },
});

const dragged = writing(threeParts);

/** Let go between two fixed points, the edge and the columns glide on to the nearest. The Page has it at once. */
export const AColumnsEdgeGlidesOn = meta.story({
  ...dragged,
  parameters: { ...dragged.parameters, moves: true },
  play: async ({ canvas, loaded }) => {
    await words(canvas, "Beans");
    const text = await textOf(canvas);
    const [edge] = edgesOf(text);
    edge!.setPointerCapture = () => {};
    const [first] = text.querySelectorAll("[data-column]");
    const part = first!.getBoundingClientRect().width / 6;
    const { clientX: middle, clientY } = middleOf(edge!);
    const at = (parts: number) => ({ ...mouse, clientX: middle + parts * part, clientY });
    /** How far the edge stands from the end of the column before it: always as far. */
    const off = () => middleOf(edge!).clientX - first!.getBoundingClientRect().right;
    const apart = off();

    await fireEvent.pointerDown(edge!, at(0));
    await fireEvent.pointerMove(edge!, at(2.4));
    await expect(shares(text)).toEqual([8.4, 3.6]);
    // It is asked for in the same moment, before any of it has moved.
    edge!.dispatchEvent(new PointerEvent("pointerup", { ...at(2.4), bubbles: true }));
    const gliding = text.getAnimations({ subtree: true });
    for (const each of gliding) each.pause();
    await expect(gliding).toHaveLength(2);
    await expect(shares(text)[0]).toBeCloseTo(8.4, 1);
    await waitFor(() => expect(widthsKept(loaded)).toEqual([8, 4]));
    for (const each of gliding) each.currentTime = 60;
    const between = shares(text)[0]!;
    await expect(between).toBeGreaterThan(8);
    await expect(between).toBeLessThan(8.4);
    await expect(off()).toBeCloseTo(apart, 0);
    for (const each of gliding) each.play();
    await settling(text);
    await expect(shares(text)).toEqual([8, 4]);
    await expect(off()).toBeCloseTo(apart, 0);
  },
});

/** Of three, only the two beside the edge change. */
export const AnEdgeOfThreeColumns = meta.story({
  ...writing([
    columns([line("Beans go along the fence.")], [line("Peas behind them.")], [line("Squash.")]),
  ]),
  play: async ({ canvas, loaded }) => {
    await words(canvas, "Squash.");
    const text = await textOf(canvas);
    const second = edgesOf(text)[1]!;
    second.setPointerCapture = () => {};
    const part = text.querySelector("[data-column]")!.getBoundingClientRect().width / 4;
    const { clientX, clientY } = middleOf(second);
    await fireEvent.pointerDown(second, { ...mouse, clientX, clientY });
    await fireEvent.pointerMove(second, { ...mouse, clientX: clientX + part, clientY });
    await fireEvent.pointerUp(second, { ...mouse, clientX: clientX + part, clientY });
    await waitFor(() => expect(widthsKept(loaded)).toEqual([4, 5, 3]));
    await expect(shares(text)).toEqual([4, 5, 3]);
  },
});

/** What the edge does, the menu of a block in a column does too. */
export const AColumnsWidthInTheMenu = meta.story({
  ...writing(threeParts),
  play: async ({ canvas, loaded, userEvent }) => {
    const menu = await openMenu(canvas, "Compost");
    await expect(within(menu).getByRole("menuitem", { name: "Column width" })).toBeVisible();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowRight}");
    await expect(await screen.findByRole("menuitem", { name: "Half Now" })).toBeVisible();
    await userEvent.click(await screen.findByRole("menuitem", { name: "A third" }));
    await waitFor(() => expect(widthsKept(loaded)).toEqual([8, 4]));
    await expect(shares(await textOf(canvas))).toEqual([8, 4]);
  },
});

/** A block is dragged from one column into the other. Between them there is room for the grip alone. */
export const DraggedToAnotherColumn = meta.story({
  ...writing(threeParts),
  play: async ({ canvas, loaded }) => {
    const grip = await gripOf(canvas, "Compost");
    await expect(canvas.queryByRole("button", { name: "Add a block below" })).toBeNull();
    const [column] = (await textOf(canvas)).querySelectorAll("[data-column]");
    await expect(grip.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      column!.getBoundingClientRect().right,
    );
    await dragOver(canvas, "Peas", "Compost");
    await becomes(loaded, "Top", "| Beans", "| Peas", "  Compost", "End");
    await dragOver(canvas, "End", "Beans");
    await becomes(loaded, "Top", "| End", "  Beans", "| Peas", "  Compost");
  },
});

const landing = () => document.querySelector<HTMLElement>("[data-slot=landing]");
/** Takes the block of these words along to the right or the left edge of others, and holds it there. */
async function holdBeside(
  canvas: Canvas,
  text: string,
  target: string,
  side: "left" | "right",
): Promise<HTMLElement> {
  const grip = await gripOf(canvas, text);
  const from = middleOf(grip);
  const { left, right, top, height } = (await words(canvas, target)).getBoundingClientRect();
  const clientX = side === "right" ? right - 12 : left - 48;
  const clientY = top + height / 2;
  await fireEvent.pointerDown(grip, { ...mouse, ...from });
  // Straight up or down at first, where it lands between two.
  await fireEvent.pointerMove(grip, { ...mouse, clientX: from.clientX, clientY: clientY + 8 });
  await waitFor(() => expect(landing()!.offsetWidth).toBeGreaterThan(landing()!.offsetHeight));
  await fireEvent.pointerMove(grip, { ...mouse, clientX, clientY });
  await waitFor(() => expect(landing()!.offsetHeight).toBeGreaterThan(landing()!.offsetWidth));
  return grip;
}
async function dropBeside(...held: Parameters<typeof holdBeside>): Promise<void> {
  await fireEvent.pointerUp(await holdBeside(...held), mouse);
}

const apart = [
  line("Top"),
  line("Beans go along the fence, and peas stand behind them where the wind is least."),
  line("Compost is spread in March."),
  line("End"),
];

/** At the right edge of a block a line stands beside it: let go, the two are in columns. */
export const HeldBesideABlock = meta.story({
  ...writing(apart),
  play: async ({ canvas }) => {
    await holdBeside(canvas, "Compost is spread in March.", "Top", "right");
    const top = (await words(canvas, "Top")).getBoundingClientRect();
    const shown = landing()!.getBoundingClientRect();
    await expect(shown.left).toBeGreaterThan(top.right);
    await expect(shown.height).toBeCloseTo(top.height, 0);
  },
});

/** Pulled out to the left it comes before the other one. One more goes between them or behind, up to three. */
export const DraggedBesideOthers = meta.story({
  ...writing([line("Beans"), line("Peas"), line("Compost"), line("Squash")]),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretBehind(canvas, "Peas");
    await dropBeside(canvas, "Peas", "Beans", "right");
    await becomes(loaded, "| Beans", "| Peas", "Compost", "Squash");
    // It is one step to take back.
    await userEvent.keyboard("{Control>}z{/Control}");
    await becomes(loaded, "Beans", "Peas", "Compost", "Squash");
    await dropBeside(canvas, "Peas", "Beans", "left");
    await becomes(loaded, "| Peas", "| Beans", "Compost", "Squash");
    await dropBeside(canvas, "Compost", "Peas", "right");
    await becomes(loaded, "| Peas", "| Compost", "| Beans", "Squash");
    // There is no room for a fourth, but they change places.
    const grip = await gripOf(canvas, "Squash");
    const { right, top } = (await words(canvas, "Beans")).getBoundingClientRect();
    await fireEvent.pointerDown(grip, { ...mouse, ...middleOf(grip) });
    await fireEvent.pointerMove(grip, { ...mouse, clientX: right - 4, clientY: top + 8 });
    await waitFor(() => expect(landing()!.offsetWidth).toBeGreaterThan(landing()!.offsetHeight));
    await userEvent.keyboard("{Escape}");
    await dropBeside(canvas, "Peas", "Beans", "right");
    await becomes(loaded, "| Compost", "| Beans", "| Peas", "Squash");
  },
});

/** Dragged out again, a column that held nothing else goes, and the last one is as wide as the text. */
export const DraggedOutOfColumns = meta.story({
  ...writing([line("Top"), columns([line("Beans")], [line("Compost")]), line("End")]),
  play: async ({ canvas, loaded }) => {
    await dragOver(canvas, "Compost", "End");
    await becomes(loaded, "Top", "Beans", "Compost", "End");
  },
});

/** In a card a block goes beside those in there at their edge, and beside the card at its own. */
export const DraggedBesideInACard = meta.story({
  ...writing([card(null, line("Beans"), line("Peas")), line("Compost")]),
  play: async ({ canvas, loaded }) => {
    await dropBeside(canvas, "Peas", "Beans", "right");
    const inCard = () => serverOf(loaded, page.id).doc.firstChild!;
    await waitFor(() => expect(inCard().firstChild!.type.name).toBe("columns"));
    const box = canvas.getByRole("group", { name: "Card" }).getBoundingClientRect();
    const grip = await gripOf(canvas, "Compost");
    await fireEvent.pointerDown(grip, { ...mouse, ...middleOf(grip) });
    const clientY = box.top + box.height / 2;
    await fireEvent.pointerMove(grip, { ...mouse, clientX: box.right + 2, clientY });
    await waitFor(() => expect(landing()!.offsetHeight).toBeGreaterThan(box.height - 2));
    await fireEvent.pointerUp(grip, mouse);
    await waitFor(() => expect(inCard().type.name).toBe("columns"));
    await expect(inCard().firstChild!.firstChild!.type.name).toBe("card");
  },
});

/** The menu does it too, where there is a block above. */
export const PutBesideByTheMenu = meta.story({
  ...writing([line("Beans"), line("Peas"), line("Compost")]),
  play: async ({ canvas, loaded, userEvent }) => {
    const name = "Put beside the block above";
    let menu = await openMenu(canvas, "Beans");
    await expect(
      within(menu).getByRole("menuitem", { name: new RegExp(`^${name}`) }),
    ).toHaveAttribute("aria-disabled", "true");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    for (const text of ["Peas", "Compost"]) {
      menu = await openMenu(canvas, text);
      await userEvent.click(within(menu).getByRole("menuitem", { name }));
      await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    }
    await becomes(loaded, "| Beans", "| Peas", "| Compost");
  },
});

const lineAround = (text: HTMLElement) =>
  getComputedStyle(text.querySelector("[data-columns]")!).outlineColor;
const unseen = "rgba(0, 0, 0, 0)";

/** A thin line shows where columns stand and end while the caret or the pointer is in them, and nothing of it otherwise. */
export const WhereColumnsStand = meta.story({
  ...writing([
    line("What is left to do, and what it takes."),
    columns(
      [heading(1, "Still open"), line("Beans go along the fence."), line("Peas behind them.")],
      [heading(1, "By when"), line("The rest waits until March.")],
    ),
    line("End"),
  ]),
  play: async ({ canvas }) => {
    const text = await textOf(canvas);
    await caretBehind(canvas, "End");
    await waitFor(() => expect(lineAround(text)).toBe(unseen));
    await caretBehind(canvas, "The rest waits until March.");
    await waitFor(() => expect(lineAround(text)).not.toBe(unseen));
    await caretBehind(canvas, "End");
    await waitFor(() => expect(lineAround(text)).toBe(unseen));
    // So it does for a block whose grip shows, which stands outside of them.
    await gripOf(canvas, "Beans go along the fence.");
    await waitFor(() => expect(lineAround(text)).not.toBe(unseen));
  },
});

/** While a block is dragged, all columns of the Page show where they are. */
export const ColumnsShowInADrag = meta.story({
  ...writing(threeParts),
  play: async ({ canvas }) => {
    const text = await textOf(canvas);
    const grip = await gripOf(canvas, "End");
    await expect(lineAround(text)).toBe(unseen);
    const { left, top } = (await words(canvas, "Peas")).getBoundingClientRect();
    await fireEvent.pointerDown(grip, { ...mouse, ...middleOf(grip) });
    await fireEvent.pointerMove(grip, { ...mouse, clientX: left + 8, clientY: top + 2 });
    await waitFor(() => expect(lineAround(text)).not.toBe(unseen));
  },
});

/** On a phone "Move down" takes a block through the columns, one place at a time. */
export const MovedThroughColumnsOnAPhone = meta.story({
  ...writing(threeParts),
  ...phone,
  play: async ({ canvas, loaded, userEvent }) => {
    await caretBehind(canvas, "Peas");
    await userEvent.click(await canvas.findByRole("button", { name: "This block" }));
    const panel = within(await canvas.findByRole("group", { name: "This block" }));
    await expect(panel.getByRole("button", { name: "Stack the columns" })).toBeVisible();
    await userEvent.click(panel.getByRole("button", { name: "Move down" }));
    await becomes(loaded, "Top", "| Beans", "| Peas", "  Compost", "End");
    await userEvent.click(panel.getByRole("button", { name: "Move down" }));
    await userEvent.click(panel.getByRole("button", { name: "Move down" }));
    await becomes(loaded, "Top", "| Beans", "| Compost", "Peas", "End");
  },
});
