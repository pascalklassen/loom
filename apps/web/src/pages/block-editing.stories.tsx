import { expect, fireEvent, screen, waitFor, within } from "storybook/test";
import { settling } from "@loom/ui/lib/motion";
import {
  caretIn,
  outline,
  serverOf,
  textOf,
  titleOf,
  writingOn,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { keyboardUp } from "../../.storybook/touch.ts";
import {
  bullets,
  checklist,
  columns,
  divider,
  docOf,
  equationBlock,
  everyBlock,
  foldingHeading,
  heading,
  line,
  numbers,
  pageIds,
  quote,
  samplePage,
} from "./page-samples.ts";

// Adding blocks with "/" and "+", and marking, moving and changing them, with the
// grip and from the keyboard.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage(pageIds.plan, "Beds for next year", 50);

const beds = docOf(
  heading(1, "Along the fence"),
  line("Beans need something to climb, so they stand behind the peas."),
  bullets(
    ["Runner beans", bullets(["Two rows"], ["Sown in May"])],
    ["Peas, the early ones"],
    ["Squash at the end, where the compost was"],
  ),
  line("The row nearest the path is kept for what gets picked every day."),
  quote("Plant peas and potatoes by the first of April."),
  divider,
  checklist(["Order seeds", false], ["Mend the fence", true]),
);

/** Resolves once the server has the text like this. */
const becomes = (loaded: Loaded, expected: string[]) =>
  waitFor(() => expect(outline(serverOf(loaded, page.id).doc)).toBe(expected.join("\n")));

// ---------------------------------------------------------------- hands

type Matcher = string | RegExp | ((text: string, element: Element | null) => boolean);
/** The element these words stand in. */
const words = async (canvas: Canvas, text: Matcher): Promise<HTMLElement> =>
  within(await textOf(canvas)).findByText(text);

/** Puts the caret behind the first letters of a line. */
async function caretAfter(canvas: Canvas, start: string): Promise<void> {
  const element = await words(
    canvas,
    (_, each) =>
      each !== null &&
      /^(P|H\d)$/.test(each.tagName) &&
      each.textContent !== null &&
      each.textContent.startsWith(start),
  );
  caretIn(element, start.length);
}

const list = () => screen.findByRole("listbox", { name: "Add a block" });
const offered = async () =>
  within(await list())
    .getAllByRole("option")
    .map((each) => each.textContent);

const grip = { name: "Move or change this block" };
const mouse = { pointerId: 1, pointerType: "mouse", button: 0 };

/** Rests the pointer on the line with these words, and gives the grip that shows for it. */
async function gripOf(
  canvas: Canvas,
  text: string | RegExp,
  { name } = grip,
): Promise<HTMLElement> {
  const { left, top, height } = (await words(canvas, text)).getBoundingClientRect();
  await fireEvent.pointerMove(await textOf(canvas), {
    ...mouse,
    clientX: left + 4,
    clientY: top + height / 2,
  });
  return canvas.findByRole("button", { name });
}
const middleOf = (element: Element) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { clientX: left + width / 2, clientY: top + height / 2 };
};
async function openMenu(canvas: Canvas, text: string | RegExp, by = grip): Promise<HTMLElement> {
  const button = await gripOf(canvas, text, by);
  await fireEvent.pointerDown(button, { ...mouse, ...middleOf(button) });
  await fireEvent.pointerUp(button, { ...mouse, ...middleOf(button) });
  return screen.findByRole("menu");
}
/** Drags the block of these words until the pointer is at `to`, and holds it there. */
async function drag(
  canvas: Canvas,
  text: string,
  to: { y: number; right?: number },
): Promise<HTMLElement> {
  const button = await gripOf(canvas, text);
  const from = middleOf(button);
  await fireEvent.pointerDown(button, { ...mouse, ...from });
  for (const part of [0.5, 1]) {
    await fireEvent.pointerMove(button, {
      ...mouse,
      clientX: from.clientX + (to.right ?? 0) * part,
      clientY: from.clientY + (to.y - from.clientY) * part,
    });
  }
  return button;
}
const lifted = () => document.querySelector<HTMLElement>("[data-slot=lifted]");
const landing = () => document.querySelector<HTMLElement>("[data-slot=landing]");
const top = async (canvas: Canvas, text: string) =>
  (await words(canvas, text)).getBoundingClientRect().top;

const marked = async (canvas: Canvas) =>
  [...(await textOf(canvas)).querySelectorAll("[data-marked]")].map((each) => each.textContent);

// ---------------------------------------------------------------- the list

/** "/" on an empty line lists every kind of block; the first one is what Enter takes. */
export const TheList = meta.story({
  ...writingOn(page, docOf(line("Beans by the fence."), line(""))),
  play: async ({ canvas, userEvent }) => {
    const text = await textOf(canvas);
    text.focus();
    document.getSelection()!.collapse(text.lastElementChild, 0);
    await userEvent.keyboard("/");
    await expect(await offered()).toEqual([
      "Text",
      "Large heading",
      "Heading",
      "Small heading",
      "Bullets",
      "Numbers",
      "Checklist",
      "Quote",
      "Callout",
      "Code",
      "Folding section",
      "Large folding heading",
      "Folding heading",
      "Small folding heading",
      "Page",
      "Picture",
      "File",
      "Embed",
      "2 columns",
      "3 columns",
      "4 columns",
      "Synced block",
      "Card",
      "Table",
      "Tabs",
      "Divider",
      "Diagram",
      "Equation",
      "Equation in the line",
      "Date",
      "Reminder",
      "View of a Database",
      "Button for new rows",
      "Custom block",
    ]);
    const box = await list();
    const [first] = within(box).getAllByRole("option");
    await expect(first).toHaveAttribute("aria-selected", "true");
    await expect(text).toHaveAttribute("aria-activedescendant", first!.id);
    await expect(text).toHaveFocus();
    await expect(box.parentElement!.offsetWidth).toBe(18 * 16);
    await expect(first!.offsetHeight).toBe(30);
  },
});

/** Typing narrows it, by a kind's name or another word for it, and the arrows go through what is left. */
export const TheListNarrowed = meta.story({
  ...writingOn(page),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await textOf(canvas));
    await userEvent.keyboard("/todo");
    await expect(await offered()).toEqual(["Checklist"]);
    await userEvent.keyboard("{Backspace>4/}head");
    await expect(await offered()).toEqual([
      "Large heading",
      "Heading",
      "Small heading",
      "Large folding heading",
      "Folding heading",
      "Small folding heading",
    ]);
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowUp}{ArrowUp}");
    await expect(within(await list()).getByRole("option", { selected: true })).toHaveTextContent(
      /^Heading$/,
    );
  },
});

export const TheListWithNoMatch = meta.story({
  ...writingOn(page),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await textOf(canvas));
    await userEvent.keyboard("/spreadsheet");
    await expect(await canvas.findByText("Nothing by that name.")).toBeVisible();
    await expect(screen.queryByRole("option")).toBeNull();
  },
});

/** Enter takes the first match, in place of what was typed; the caret stays in the line. */
export const EnterTakesTheFirst = meta.story({
  ...writingOn(page),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await textOf(canvas));
    await userEvent.keyboard("/head{Enter}Fence{Enter}/list{Enter}Beans{Enter}Peas");
    await becomes(loaded, ["# Fence", "- Beans", "- Peas"]);
    // Words that are there already become the kind.
    await userEvent.keyboard(" and mint /quo{Enter}");
    await becomes(loaded, ["# Fence", "- Beans", "> Peas and mint"]);
    await userEvent.keyboard("{Enter}Sown /div{Enter}Done");
    await becomes(loaded, ["# Fence", "- Beans", "> Peas and mint", "> Sown", "---", "Done"]);
    await userEvent.keyboard("{Enter}/div{Enter}");
    await becomes(loaded, [
      "# Fence",
      "- Beans",
      "> Peas and mint",
      "> Sown",
      "---",
      "Done",
      "---",
      "",
    ]);
    await userEvent.keyboard("/text");
    await userEvent.click(within(await list()).getByRole("option", { name: "Text" }));
    await userEvent.keyboard("End");
    await expect(await textOf(canvas)).toHaveTextContent(/DoneEnd$/);
  },
});

/** Esc closes it and leaves the "/", and so does a sentence. A "/" inside a word opens nothing. */
export const TheSlashStays = meta.story({
  ...writingOn(page),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await textOf(canvas));
    await userEvent.keyboard("/he");
    await list();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    await userEvent.keyboard("y, and/or");
    await expect(screen.queryByRole("listbox")).toBeNull();
    await userEvent.keyboard(" / or");
    await expect(screen.queryByRole("listbox")).toBeNull();
    await userEvent.keyboard(" /usr is");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    await userEvent.keyboard("{Enter}Next");
    await becomes(loaded, ["/hey, and/or / or /usr is", "Next"]);
    await expect(await marked(canvas)).toEqual([]);
  },
});

/** "+" opens the same list on a new line below; under an item, that is the next item. */
export const AddedWithPlus = meta.story({
  ...writingOn(page, beds),
  play: async ({ canvas, loaded, userEvent }) => {
    await gripOf(canvas, "Peas, the early ones");
    await userEvent.click(canvas.getByRole("button", { name: "Add a block below" }));
    await expect(await offered()).toHaveLength(34);
    await expect(await textOf(canvas)).toHaveFocus();
    await userEvent.keyboard("{Escape}Mint");
    await gripOf(canvas, /^The row nearest/);
    await userEvent.click(canvas.getByRole("button", { name: "Add a block below" }));
    await userEvent.keyboard("h2{Enter}Herbs");
    await becomes(loaded, [
      "# Along the fence",
      "Beans need something to climb, so they stand behind the peas.",
      "- Runner beans",
      "  - Two rows",
      "  - Sown in May",
      "- Peas, the early ones",
      "- Mint",
      "- Squash at the end, where the compost was",
      "The row nearest the path is kept for what gets picked every day.",
      "## Herbs",
      "> Plant peas and potatoes by the first of April.",
      "---",
      "[ ] Order seeds",
      "[x] Mend the fence",
    ]);
  },
});

/** On a phone's width the list keeps inside the page. */
export const TheListOnAPhone = meta.story({
  ...writingOn(page, docOf(line("What grows by the fence: "))),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "What grows by the fence: ");
    await userEvent.keyboard("/");
    await expect(await offered()).toHaveLength(34);
    const main = canvas.getByRole("main");
    await expect(main.scrollWidth).toBe(main.clientWidth);
  },
});

const rows = writingOn(
  page,
  docOf(...Array.from({ length: 12 }, (_, index) => line(`Row ${"ABCDEFGHIJKL"[index]}`))),
);

/** With the phone's keyboard up there is little room: the list takes what there is, and scrolls. */
export const TheListWithLittleRoom = meta.story({
  ...rows,
  globals: { viewport: { value: "phone" } },
  parameters: { ...rows.parameters, viewport: keyboardUp },
  play: async ({ canvas, userEvent }) => {
    const main = canvas.getByRole("main");
    const fits = async (start: string) => {
      await caretAfter(canvas, start);
      await userEvent.keyboard(" /");
      await expect(await offered()).toHaveLength(34);
      const box = (await list()).parentElement!;
      const [shown, room] = [box.getBoundingClientRect(), main.getBoundingClientRect()];
      await expect(shown.top).toBeGreaterThanOrEqual(room.top);
      await expect(shown.bottom).toBeLessThanOrEqual(room.bottom);
      // The one that Enter takes shows, the last one too.
      const takenShows = async () => {
        const taken = within(box).getByRole("option", { selected: true }).getBoundingClientRect();
        await expect(taken.top).toBeGreaterThanOrEqual(shown.top);
        await expect(taken.bottom).toBeLessThanOrEqual(shown.bottom);
      };
      await takenShows();
      await userEvent.keyboard("{ArrowUp}");
      await takenShows();
      await userEvent.keyboard("{ArrowDown}");
      await takenShows();
      return shown.top - (await words(canvas, `${start} /`)).getBoundingClientRect().top;
    };
    // Near the top there is more room under the line, though the bar takes some of it.
    await words(canvas, "Row A");
    main.scrollTop = 120;
    await expect(await fits("Row A")).toBeGreaterThan(0);
    await userEvent.keyboard("{Escape}");
    await expect(await fits("Row I")).toBeLessThan(0);
  },
});

// ---------------------------------------------------------------- the grip

/** A click on the grip opens what can be done to its block. */
export const TheGripsMenu = meta.story({
  ...writingOn(page, beds),
  play: async ({ canvas }) => {
    const menu = await openMenu(canvas, "Peas, the early ones");
    await expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((each) => each.textContent!.replace(/Alt.*$|⌥.*$/, "")),
    ).toEqual([
      "Turn into",
      "Put in a card",
      "Duplicate",
      "Copy link",
      "Copy and sync",
      "Move to…",
      "Move up",
      "Move down",
      "Put beside the block above",
      "Ask Claude",
      "Delete",
    ]);
    // It says which block it is about.
    await expect(await marked(canvas)).toEqual(["Peas, the early ones"]);
  },
});

/** The kinds to turn it into, with a check at the one it is. */
export const TurnInto = meta.story({
  ...writingOn(page, beds),
  play: async ({ canvas, loaded, userEvent }) => {
    const menu = await openMenu(canvas, "Peas, the early ones");
    await userEvent.keyboard("{ArrowDown}{ArrowRight}");
    const kinds = await screen.findByRole("menu", { name: "Turn into" });
    await expect(menu).toBeVisible();
    await expect(within(kinds).getAllByRole("menuitem")).toHaveLength(15);
    await expect(within(kinds).getByRole("menuitem", { name: "Bullets Now" })).toBeVisible();
    await expect(outline(serverOf(loaded, page.id).doc)).toContain("- Peas, the early ones");
  },
});

/** Everything in the menu does what it says to its block alone, and the caret stays where it was. */
export const TheMenuAtWork = meta.story({
  ...writingOn(page, docOf(line("One"), bullets(["Two", bullets(["In two"])], ["Three"]))),
  play: async ({ canvas, loaded, userEvent }) => {
    const choose = async (text: string, ...names: string[]) => {
      await openMenu(canvas, text);
      for (const name of names) {
        const item = await screen.findByRole("menuitem", { name: new RegExp(`^${name}`) });
        if (name === "Turn into") await userEvent.keyboard("{ArrowDown}{ArrowRight}");
        else await userEvent.click(item);
      }
      await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
      await expect(await textOf(canvas)).toHaveFocus();
    };
    await caretAfter(canvas, "Thr");
    await choose("Two", "Duplicate");
    await becomes(loaded, ["One", "- Two", "  - In two", "- Two", "  - In two", "- Three"]);
    await choose("Three", "Move up");
    await becomes(loaded, ["One", "- Two", "  - In two", "- Three", "- Two", "  - In two"]);
    await choose("One", "Move down");
    await becomes(loaded, ["- Two", "  - In two", "- Three", "- Two", "  - In two", "One"]);
    await choose("Three", "Turn into", "Large heading");
    await becomes(loaded, ["- Two", "  - In two", "# Three", "- Two", "  - In two", "One"]);
    await choose("One", "Delete");
    await becomes(loaded, ["- Two", "  - In two", "# Three", "- Two", "  - In two"]);
    // Shut without a choice, the caret has it back as well.
    await openMenu(canvas, "Three");
    await userEvent.keyboard("{Escape}");
    await userEvent.keyboard("ough");
    await becomes(loaded, ["- Two", "  - In two", "# Throughee", "- Two", "  - In two"]);
    // Each is one step to take back.
    await userEvent.keyboard("{Control>}zz{/Control}");
    await becomes(loaded, ["- Two", "  - In two", "# Three", "- Two", "  - In two", "One"]);
  },
});

/** Opened from elsewhere, the menu gives the focus back there; without a caret, its block gets it. */
export const TheMenuGivesTheFocusBack = meta.story({
  ...writingOn(page, docOf(line("One"), line("Two"))),
  play: async ({ canvas, loaded, userEvent }) => {
    await openMenu(canvas, "One");
    await userEvent.click(screen.getByRole("menuitem", { name: /^Move down/ }));
    await userEvent.keyboard("!");
    await becomes(loaded, ["Two", "One!"]);
    const title = await titleOf(canvas);
    title.focus();
    await openMenu(canvas, "Two");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await expect(title).toHaveFocus();
  },
});

/** Held over a gap: a line shows where the block will land, and a faint copy of it is at the pointer. */
export const ADrag = meta.story({
  ...writingOn(page, beds),
  play: async ({ canvas }) => {
    await drag(canvas, "Peas, the early ones", { y: (await top(canvas, "Runner beans")) - 1 });
    await waitFor(() => expect(landing()).toBeVisible());
    const shown = landing()!.getBoundingClientRect();
    await expect(Math.abs(shown.top - (await top(canvas, "Runner beans")))).toBeLessThan(6);
    await expect(await marked(canvas)).toEqual(["Peas, the early ones"]);
    await expect(lifted()).toHaveTextContent(/^Peas, the early ones$/);
    // It came as far as the pointer did, and the block itself stays.
    const [copy, block] = [
      lifted()!.querySelector("li")!,
      await words(canvas, "Peas, the early ones"),
    ];
    await expect(copy.getBoundingClientRect().top).toBeLessThan(
      block.getBoundingClientRect().top - 20,
    );
  },
});

/** Several blocks go together, and all of each is under one blue fill, whatever it has of its own. */
export const SeveralDragged = meta.story({
  ...writingOn(
    page,
    docOf(
      line("Before the frost"),
      quote("Plant peas and potatoes by the first of April."),
      numbers(["Order seeds"], ["Mend the fence"]),
      divider,
      line("After it"),
    ),
  ),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "Plant peas");
    await userEvent.keyboard("{Escape}{Shift>}{ArrowDown}{ArrowDown}{/Shift}");
    await waitFor(async () => expect(await marked(canvas)).toHaveLength(3));
    await drag(canvas, "Order seeds", {
      y: (await top(canvas, "Before the frost")) - 2,
      right: 60,
    });
    await waitFor(() => expect(landing()).toBeVisible());
    await expect(lifted()!.children).toHaveLength(3);
    await expect(lifted()!.querySelector("[id], [data-marked]")).toBeNull();
  },
});

/** Esc ends a drag where it began. */
export const ADragCancelled = meta.story({
  ...writingOn(page, beds),
  play: async ({ canvas, loaded, userEvent }) => {
    const before = outline(serverOf(loaded, page.id).doc);
    const button = await drag(canvas, "Peas, the early ones", {
      y: await top(canvas, "Along the fence"),
    });
    await waitFor(() => expect(landing()).toBeVisible());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(landing()).toBeNull());
    await waitFor(() => expect(lifted()).toBeNull());
    await fireEvent.pointerUp(button, mouse);
    await expect(await marked(canvas)).toEqual([]);
    await expect(screen.queryByRole("menu")).toBeNull();
    await expect(outline(serverOf(loaded, page.id).doc)).toBe(before);
    await expect((await textOf(canvas)).textContent).toMatch(/Two rowsSown in MayPeas/);
  },
});

/** Let go, the block is where the line was; an item goes into a list like its own, at its depth too. */
export const ADrop = meta.story({
  ...writingOn(
    page,
    docOf(
      line("Top"),
      bullets(["One", bullets(["In one"])], ["Two"]),
      checklist(["Box", false]),
      quote("End"),
    ),
  ),
  play: async ({ canvas, loaded }) => {
    const drop = async (text: string, to: { y: number; right?: number }) => {
      const button = await drag(canvas, text, to);
      await waitFor(() => expect(landing()).toBeVisible());
      await fireEvent.pointerUp(button, mouse);
      await waitFor(() => expect(landing()).toBeNull());
      await expect(lifted()).toBeNull();
      // The others are measured once they are there.
      await settling(await textOf(canvas));
    };
    const under = async (text: string) =>
      (await words(canvas, text)).getBoundingClientRect().bottom;
    // Straight down from its own place, to the end of the list it is in.
    await drop("One", { y: await under("Two") });
    await becomes(loaded, ["Top", "- Two", "- One", "  - In one", "[ ] Box", "> End"]);
    // Further in, it goes under the item above.
    await drop("Two", { y: await under("In one"), right: 24 });
    await becomes(loaded, ["Top", "- One", "  - In one", "  - Two", "[ ] Box", "> End"]);
    // Between other blocks an item starts a list of its own.
    await drop("In one", { y: (await top(canvas, "Top")) - 4 });
    await becomes(loaded, ["- In one", "Top", "- One", "  - Two", "[ ] Box", "> End"]);
    // A checklist takes no bullets.
    await drop("One", { y: await under("End") });
    await becomes(loaded, ["- In one", "Top", "[ ] Box", "> End", "- One", "  - Two"]);
    await drop("End", { y: (await top(canvas, "Top")) - 6 });
    await becomes(loaded, ["- In one", "> End", "Top", "[ ] Box", "- One", "  - Two"]);
  },
});

/** Pressed, the grip stays wherever the pointer goes, until it is let go. */
export const TheGripStays = meta.story({
  ...writingOn(page, beds),
  play: async ({ canvas }) => {
    const text = await textOf(canvas);
    const button = await gripOf(canvas, "Peas, the early ones");
    const at = middleOf(button);
    await fireEvent.pointerDown(button, { ...mouse, ...at });
    await fireEvent.pointerMove(text, { ...mouse, clientX: at.clientX, clientY: at.clientY - 300 });
    await fireEvent.pointerLeave(text.closest("article")!, mouse);
    await fireEvent.pointerMove(button, {
      ...mouse,
      clientX: at.clientX,
      clientY: at.clientY - 60,
    });
    await expect(button).toBeInTheDocument();
    await waitFor(() => expect(landing()).toBeVisible());
    await fireEvent.pointerUp(button, mouse);
  },
});

// ---------------------------------------------------------------- with the mouse

/** Presses beside the text, as high as one line, and drags to another; `right` is from the text's left edge. */
async function dragBeside(
  canvas: Canvas,
  from: string,
  to: string,
  right = 80,
): Promise<{ main: HTMLElement; letGo: () => Promise<void> }> {
  const main = canvas.getByRole("main");
  const { left } = (await textOf(canvas)).getBoundingClientRect();
  const middle = async (text: string) => middleOf(await words(canvas, text)).clientY;
  const [start, end] = [await middle(from), await middle(to)];
  await fireEvent.pointerDown(main, { ...mouse, clientX: left - 70, clientY: start });
  // Or the browser selects words along the way (e2e/pages.spec.ts has a real mouse).
  await expect(await fireEvent.mouseDown(main, { clientX: left - 70, clientY: start })).toBe(false);
  for (const part of [0.1, 0.5, 1]) {
    await fireEvent.pointerMove(main, {
      ...mouse,
      clientX: left - 70 + (70 + right) * part,
      clientY: start + (end - start) * part,
    });
  }
  return { main, letGo: async () => void (await fireEvent.pointerUp(main, mouse)) };
}
const marking = () => document.querySelector("[data-slot=marking]");
const squash = "Squash at the end, where the compost was";

/** Pressed beside the text and dragged, the mouse marks every block that its box touches. */
export const MarkedWithTheMouse = meta.story({
  ...writingOn(page, beds),
  play: async ({ canvas }) => {
    await dragBeside(canvas, "Peas, the early ones", squash);
    await waitFor(async () =>
      expect(await marked(canvas)).toEqual(["Peas, the early ones", squash]),
    );
    await expect(marking()).toBeVisible();
  },
});

const seeMore = docOf(
  heading(1, "Along the fence"),
  line("Beans need something to climb."),
  heading(2, "See more"),
  foldingHeading(3, "What the beds hold", line("Beans and peas.")),
  foldingHeading(3, "What is still to do", line("Mend the fence.")),
  foldingHeading(3, "The year ahead", line("Sow in May.")),
  equationBlock("\\frac{a}{b}"),
);

/** Folding sections and an equation are marked whole, as lines are. */
export const FoldingSectionsMarked = meta.story({
  ...writingOn(page, seeMore),
  play: async ({ canvas }) => {
    const { letGo } = await dragBeside(canvas, "See more", "The year ahead");
    await letGo();
    await waitFor(async () =>
      expect(await marked(canvas)).toEqual([
        "See more",
        expect.stringContaining("What the beds hold"),
        expect.stringContaining("What is still to do"),
        expect.stringContaining("The year ahead"),
      ]),
    );
    await expect(canvas.queryByRole("toolbar", { name: "Selected text" })).toBeNull();
  },
});

/** A press beside the text that isn't dragged takes the caret out of it, as anywhere. */
export const APressBesideTheText = meta.story({
  ...writingOn(page, beds),
  play: async ({ canvas }) => {
    await caretAfter(canvas, "Peas, the early");
    await expect(await textOf(canvas)).toHaveFocus();
    const main = canvas.getByRole("main");
    const at = { clientX: main.getBoundingClientRect().left + 20, clientY: 300 };
    await fireEvent.pointerDown(main, { ...mouse, ...at });
    await fireEvent.mouseDown(main, at);
    await fireEvent.pointerUp(main, { ...mouse, ...at });
    await expect(await textOf(canvas)).not.toHaveFocus();
    await expect(await marked(canvas)).toEqual([]);
  },
});

/** Let go, they stay marked, and the keys and the grip go on with them. */
export const TheMouseThenTheKeys = meta.story({
  ...writingOn(page, beds),
  play: async ({ canvas, loaded, userEvent }) => {
    // Upwards, and so Shift and an arrow go on at the upper end.
    const { main, letGo } = await dragBeside(canvas, squash, "Peas, the early ones");
    await letGo();
    await waitFor(() => expect(marking()).toBeNull());
    await expect(await marked(canvas)).toEqual(["Peas, the early ones", squash]);
    await expect(await textOf(canvas)).toHaveFocus();
    await userEvent.keyboard("{Shift>}{ArrowDown}{/Shift}");
    await waitFor(async () => expect(await marked(canvas)).toEqual([squash]));
    // A click beside the text lets go of them.
    await fireEvent.pointerDown(main, { ...mouse, clientX: 400, clientY: 700 });
    await fireEvent.pointerUp(main, { ...mouse, clientX: 400, clientY: 700 });
    await waitFor(async () => expect(await marked(canvas)).toEqual([]));
    // From inside an item on, it is what is in the item, and then the item.
    const inner = await dragBeside(canvas, "Two rows", "Sown in May");
    await waitFor(async () => expect(await marked(canvas)).toEqual(["Two rows", "Sown in May"]));
    await inner.letGo();
    await userEvent.keyboard("{Delete}");
    await waitFor(() =>
      expect(outline(serverOf(loaded, page.id).doc)).not.toMatch(/Two rows|Sown/),
    );
  },
});

/** Esc on the way gives back what was selected before. */
export const MarkingCancelled = meta.story({
  ...writingOn(page, beds),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Peas");
    const { letGo } = await dragBeside(canvas, "Along the fence", squash);
    await waitFor(async () => expect(await marked(canvas)).toHaveLength(3));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(marking()).toBeNull());
    await letGo();
    await expect(await marked(canvas)).toEqual([]);
    await userEvent.keyboard("!");
    await waitFor(() => expect(outline(serverOf(loaded, page.id).doc)).toContain("- Peas!, the"));
  },
});

/** Shift and a click mark on to that block, on its words once one is marked, and on its grip always. */
export const MarkedWithShift = meta.story({
  ...writingOn(page, beds),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "Peas");
    const button = await gripOf(canvas, squash);
    await fireEvent.pointerDown(button, { ...mouse, ...middleOf(button), shiftKey: true });
    await fireEvent.pointerUp(button, { ...mouse, ...middleOf(button), shiftKey: true });
    await waitFor(async () =>
      expect(await marked(canvas)).toEqual(["Peas, the early ones", squash]),
    );
    await expect(screen.queryByRole("menu")).toBeNull();
    const row = await words(canvas, /^The row nearest/);
    await fireEvent.mouseDown(row, { button: 0, shiftKey: true, ...middleOf(row) });
    // Past the end of the list it takes all of it.
    await waitFor(async () => expect((await marked(canvas))[1]).toMatch(/^The row nearest/));
    await expect(await marked(canvas)).toHaveLength(2);
    await userEvent.keyboard("{Escape}");
    await waitFor(async () => expect(await marked(canvas)).toEqual([]));
  },
});

/** With words selected in several blocks, the grip of any of them is about them all. */
export const TheGripOfSelectedWords = meta.story({
  ...writingOn(page, docOf(line("One"), line("Two"), line("Three"), line("Four"))),
  play: async ({ canvas, loaded, userEvent }) => {
    const [two, three] = [await words(canvas, "Two"), await words(canvas, "Three")];
    (await textOf(canvas)).focus();
    document.getSelection()!.setBaseAndExtent(two.firstChild!, 1, three.firstChild!, 3);
    const under = (await words(canvas, "Four")).getBoundingClientRect().bottom;
    const button = await drag(canvas, "Three", { y: under });
    await waitFor(() => expect(landing()).toBeVisible());
    await expect(await marked(canvas)).toEqual(["Two", "Three"]);
    await fireEvent.pointerUp(button, mouse);
    await becomes(loaded, ["One", "Four", "Two", "Three"]);
    // One that has none of the words is still by itself.
    await openMenu(canvas, "One");
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    await becomes(loaded, ["Four", "Two", "Three"]);
  },
});

const inColumns = docOf(
  line("Over"),
  columns([line("Left"), line("Left too")], [line("Right"), line("Right too")]),
  line("Under"),
);
/** In columns only those are marked that the box reaches; across several it is all of them. */
export const MarkedInColumns = meta.story({
  ...writingOn(page, inColumns),
  play: async ({ canvas }) => {
    const left = await dragBeside(canvas, "Left", "Left too");
    await waitFor(async () => expect(await marked(canvas)).toEqual(["Left", "Left too"]));
    await left.letGo();
    await dragBeside(canvas, "Left", "Left too", 600);
    await waitFor(async () => expect(await marked(canvas)).toEqual(["LeftLeft tooRightRight too"]));
  },
});

// ---------------------------------------------------------------- from the keyboard

/** Esc marks the block the caret is in. */
export const OneBlockMarked = meta.story({
  ...writingOn(page, beds),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "The row nearest");
    await userEvent.keyboard("{Escape}");
    await waitFor(async () =>
      expect(await marked(canvas)).toEqual([expect.stringMatching(/^The row/)]),
    );
  },
});

/** Shift and an arrow take more of them. */
export const ThreeBlocksMarked = meta.story({
  ...writingOn(page, beds),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "Runner");
    await userEvent.keyboard("{Escape}{Shift>}{ArrowDown}{ArrowDown}{/Shift}");
    await waitFor(async () => expect(await marked(canvas)).toHaveLength(3));
    await expect((await marked(canvas))[2]).toMatch(/^Squash/);
  },
});

/** Every kind of block is under the same fill, whatever it has of its own. */
export const EveryKindMarked = meta.story({
  ...writingOn(page, everyBlock),
  play: async ({ canvas, userEvent }) => {
    const text = await textOf(canvas);
    caretIn(text.querySelector("h1, h2, h3, p")!, 1);
    await userEvent.keyboard("{Escape}{Shift>}{ArrowDown>30/}{/Shift}");
    await waitFor(async () => expect((await marked(canvas)).length).toBeGreaterThan(8));
    await expect((await marked(canvas)).length).toBe(text.children.length);
  },
});

/** The arrows go from block to block, items in items included; Shift takes more and gives back. */
export const MarkingOnward = meta.story({
  ...writingOn(page, beds),
  play: async ({ canvas, userEvent }) => {
    const now = async (...starts: string[]) => {
      const all = await marked(canvas);
      await expect(all.map((each, index) => each!.slice(0, starts[index]?.length))).toEqual(starts);
    };
    await caretAfter(canvas, "Beans need");
    await userEvent.keyboard("{Escape}");
    await now("Beans need");
    await userEvent.keyboard("{ArrowDown}");
    await now("Runner beansTwo rows");
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    await now("Sown in May");
    // Past the first of its list, it takes the item that list is in.
    await userEvent.keyboard("{Shift>}{ArrowUp}");
    await now("Two rows", "Sown in May");
    await userEvent.keyboard("{ArrowUp}");
    await now("Runner beansTwo rows");
    await userEvent.keyboard("{ArrowDown}{/Shift}{ArrowDown}");
    await now("Peas");
    // Past the end of a list it takes the whole list, and gives it back.
    await userEvent.keyboard("{Shift>}{ArrowDown}{ArrowDown}");
    await now("Runner beansTwo rowsSown in MayPeas", "The row");
    await userEvent.keyboard("{ArrowUp}{/Shift}");
    await now("Peas", "Squash");
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}");
    await now("");
    await expect((await textOf(canvas)).querySelector("hr")).toHaveAttribute("data-marked");
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}");
    await now("Mend");
    // What changes the look of its box from outside, as taking a picture does, leaves it marked.
    const text: HTMLElement = await textOf(canvas);
    const box = text.querySelector<HTMLElement>("[data-marked] > label")!;
    box.style.caretColor = "transparent";
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await now("Mend");
  },
});

/** Esc again gives the caret back, and so does a letter; what is marked is never written over. */
export const BackToTheCaret = meta.story({
  ...writingOn(page, docOf(line("One"), divider, line("Two"))),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "O");
    await userEvent.keyboard("{Escape}{Escape}-");
    await becomes(loaded, ["O-ne", "---", "Two"]);
    await userEvent.keyboard("{Escape}+");
    await becomes(loaded, ["O-+ne", "---", "Two"]);
    // Several, or a block without text, take no letters.
    await userEvent.keyboard("{Escape}{Shift>}{ArrowDown}{/Shift}x{Escape}");
    await userEvent.keyboard("{Escape}{ArrowDown}x{Enter}Between");
    await becomes(loaded, ["O-+ne", "---", "Between", "Two"]);
  },
});

/** Alt and an arrow move the block with the caret, which stays on its words. */
export const MovedFromTheKeyboard = meta.story({
  ...writingOn(
    page,
    docOf(line("One"), quote("Two", "Three"), bullets(["Four"], ["Five", bullets(["Six"])])),
  ),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "O");
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}w");
    await becomes(loaded, ["> Two", "> Three", "Owne", "- Four", "- Five", "  - Six"]);
    await userEvent.keyboard("{Alt>}{ArrowDown}{ArrowDown}{ArrowUp}{/Alt}");
    await becomes(loaded, ["> Two", "> Three", "Owne", "- Four", "- Five", "  - Six"]);
    await caretAfter(canvas, "Th");
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}-");
    await becomes(loaded, ["Owne", "> Two", "> Th-ree", "- Four", "- Five", "  - Six"]);
    // Out of an item's list, beside that item.
    await caretAfter(canvas, "Si");
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    await becomes(loaded, ["Owne", "> Two", "> Th-ree", "- Four", "- Six", "- Five"]);
    await userEvent.keyboard("{Control>}z{/Control}-");
    await becomes(loaded, ["Owne", "> Two", "> Th-ree", "- Four", "- Five", "  - Si-x"]);
    // At the top it stays.
    await caretAfter(canvas, "Ow");
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}!");
    await becomes(loaded, ["Ow!ne", "> Two", "> Th-ree", "- Four", "- Five", "  - Si-x"]);
  },
});

/** Three items marked, two of them moved past the end of their list, where they leave it. */
export const ItemsLeavingTheirList = meta.story({
  ...writingOn(page, beds),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Peas");
    await userEvent.keyboard("{Escape}{Shift>}{ArrowDown}{/Shift}{Alt>}{ArrowDown}{/Alt}");
    await becomes(loaded, [
      "# Along the fence",
      "Beans need something to climb, so they stand behind the peas.",
      "- Runner beans",
      "  - Two rows",
      "  - Sown in May",
      "The row nearest the path is kept for what gets picked every day.",
      "- Peas, the early ones",
      "- Squash at the end, where the compost was",
      "> Plant peas and potatoes by the first of April.",
      "---",
      "[ ] Order seeds",
      "[x] Mend the fence",
    ]);
    await expect(await marked(canvas)).toEqual([
      "Peas, the early ones",
      "Squash at the end, where the compost was",
    ]);
  },
});

/** Out of one list and into the next, and the way back is the same. */
export const FromListToList = meta.story({
  ...writingOn(
    page,
    docOf(
      numbers(["One"], ["Two"]),
      line("Between"),
      numbers(["Three"]),
      checklist(["Four", true]),
    ),
  ),
  play: async ({ canvas, loaded, userEvent }) => {
    const start = ["1. One", "2. Two", "Between", "1. Three", "[x] Four"];
    await caretAfter(canvas, "Tw");
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await becomes(loaded, ["1. One", "Between", "1. Two", "2. Three", "[x] Four"]);
    await userEvent.keyboard("{Alt>}{ArrowDown}{ArrowDown}{/Alt}");
    await becomes(loaded, ["1. One", "Between", "1. Three", "[x] Four", "1. Two"]);
    await userEvent.keyboard("{Alt>}{ArrowUp}{ArrowUp}{ArrowUp}{/Alt}");
    await becomes(loaded, start);
    // All the items of a list take the list along.
    await caretAfter(canvas, "Fo");
    await userEvent.keyboard("{Escape}{Alt>}{ArrowUp}{ArrowUp}{/Alt}");
    await becomes(loaded, ["1. One", "2. Two", "[x] Four", "Between", "1. Three"]);
  },
});

/** Delete removes what is marked. The last block of a Page leaves an empty line. */
export const MarkedAndDeleted = meta.story({
  ...writingOn(page, docOf(line("One"), bullets(["Two"], ["Three"]), line("Four"))),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Two");
    await userEvent.keyboard("{Escape}{Shift>}{ArrowDown}{/Shift}{Delete}!");
    await becomes(loaded, ["One!", "Four"]);
    await userEvent.keyboard("{Escape}{Shift>}{ArrowDown}{/Shift}{Delete}");
    await becomes(loaded, [""]);
    await userEvent.keyboard("{Control>}z{/Control}");
    await becomes(loaded, ["One!", "Four"]);
    await expect(await marked(canvas)).toEqual(["One!", "Four"]);
    await userEvent.keyboard("{Delete}Anew");
    await becomes(loaded, ["Anew"]);
  },
});

/** Enter opens the menu on what is marked; shut, one block gives the caret back where it was. */
export const TheMenuFromTheKeyboard = meta.story({
  ...writingOn(page, docOf(line("One"), line("Two"), heading(1, "Three"))),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Tw");
    await userEvent.keyboard("{Escape}{Enter}");
    await screen.findByRole("menuitem", { name: "Duplicate" });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await userEvent.keyboard("-");
    await becomes(loaded, ["One", "Tw-o", "# Three"]);
    // Several become one kind together, and stay marked.
    await userEvent.keyboard("{Escape}{Shift>}{ArrowDown}{/Shift}{Enter}");
    await screen.findByRole("menuitem", { name: "Duplicate" });
    await userEvent.keyboard("{ArrowDown}{ArrowRight}");
    await userEvent.click(await screen.findByRole("menuitem", { name: "Numbers" }));
    await becomes(loaded, ["One", "1. Tw-o", "2. Three"]);
    await expect(await marked(canvas)).toEqual(["Tw-o", "Three"]);
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    await becomes(loaded, ["1. Tw-o", "2. Three", "One"]);
  },
});

/** Any kind becomes any other, with its words; a list splits around an item that leaves it. */
export const EveryKindTurned = meta.story({
  ...writingOn(page),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await textOf(canvas));
    await userEvent.keyboard("- One{Enter}Two{Enter}Three");
    const turn = async (start: string, to: string, expected: string[]) => {
      await caretAfter(canvas, start);
      await userEvent.keyboard(` /${to}{Enter}{Backspace}`);
      await becomes(loaded, expected);
    };
    // The last item leaves no list behind, which the next move would go past.
    // Nor is one left in the quote, which a list could stand in: lists-in-callouts.stories.tsx.
    await turn("Three", "quote", ["- One", "- Two", "> Three"]);
    await turn("Three", "text", ["- One", "- Two", "Three"]);
    await turn("Three", "todo", ["- One", "- Two", "[ ] Three"]);
    await turn("Three", "text", ["- One", "- Two", "Three"]);
    await turn("Three", "bullets", ["- One", "- Two", "- Three"]);
    await turn("Two", "todo", ["- One", "[ ] Two", "- Three"]);
    await turn("Two", "quote", ["- One", "> Two", "- Three"]);
    await turn("Two", "h2", ["- One", "## Two", "- Three"]);
    await turn("Two", "bullets", ["- One", "- Two", "- Three"]);
    // With items of its own, and out of a list inside another.
    await userEvent.keyboard("{Enter}Deep{Enter}Under{Enter}Last");
    for (const [start, times] of [
      ["Deep", 1],
      ["Under", 2],
      ["Last", 1],
    ] as const) {
      await caretAfter(canvas, start);
      await userEvent.keyboard(`{Tab>${times}/}`);
    }
    const nested = ["- One", "- Two", "  - Deep", "    - Under", "  - Last", "- Three"];
    await becomes(loaded, nested);
    await turn("Deep", "numbers", [...nested.slice(0, 2), "  1. Deep", ...nested.slice(3)]);
    await turn("Deep", "h1", ["- One", "- Two", "# Deep", "- Under", "- Last", "- Three"]);
    await turn("Deep", "text", ["- One", "- Two", "Deep", "- Under", "- Last", "- Three"]);
    // Below an item, a divider splits its list and the caret goes on under it.
    await caretAfter(canvas, "Under");
    await userEvent.keyboard(" /div{Enter}Next");
    await becomes(loaded, [
      "- One",
      "- Two",
      "Deep",
      "- Under",
      "---",
      "Next",
      "- Last",
      "- Three",
    ]);
  },
});

/** What changes elsewhere meanwhile moves the marked block and the menu's along. */
export const MarkedWhileAChangeArrives = meta.story({
  ...writingOn(page, docOf(line("One"), line("Two"), line("Three"))),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Tw");
    await userEvent.keyboard("{Escape}");
    serverOf(loaded, page.id).typeElsewhere("Elsewhere: ", 1);
    await words(canvas, "Elsewhere: One");
    await expect(await marked(canvas)).toEqual(["Two"]);
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await becomes(loaded, ["Elsewhere: One", "Three", "Two"]);
    await openMenu(canvas, "Three");
    serverOf(loaded, page.id).typeElsewhere("Again ", 1);
    await words(canvas, "Again Elsewhere: One");
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    await becomes(loaded, ["Again Elsewhere: One", "Two"]);
  },
});

const german = { language: "de-DE" };
const foundInGerman = async () =>
  within(await screen.findByRole("listbox", { name: "Block hinzufügen" }))
    .getAllByRole("option")
    .map((each) => each.textContent);

/** Every kind of block in German, which are found by their German words and the English ones. */
export const TheListInGerman = meta.story({
  ...writingOn(page, docOf(line("Beans by the fence."), line(""))),
  globals: german,
  play: async ({ canvas, userEvent }) => {
    const text = await textOf(canvas);
    text.focus();
    document.getSelection()!.collapse(text.lastElementChild, 0);
    await userEvent.keyboard("/überschrift");
    await waitFor(async () =>
      expect(await foundInGerman()).toEqual([
        "Große Überschrift",
        "Überschrift",
        "Kleine Überschrift",
        "Große aufklappbare Überschrift",
        "Aufklappbare Überschrift",
        "Kleine aufklappbare Überschrift",
      ]),
    );
    await userEvent.keyboard("{Backspace>11/}todo");
    await waitFor(async () => expect(await foundInGerman()).toEqual(["Checkliste"]));
    await userEvent.keyboard("{Backspace>4/}");
    await waitFor(async () => expect(await foundInGerman()).toHaveLength(34));
  },
});

/** The grip's menu in German. */
export const TheGripsMenuInGerman = meta.story({
  ...writingOn(page, beds),
  globals: german,
  play: async ({ canvas }) => {
    const menu = within(
      await openMenu(canvas, "Peas, the early ones", {
        name: "Diesen Block verschieben oder ändern",
      }),
    );
    await expect(menu.getByRole("menuitem", { name: "Umwandeln in" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Claude fragen" })).toBeVisible();
  },
});
