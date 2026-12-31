import { expect, fireEvent, screen, waitFor, within } from "storybook/test";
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
  code,
  divider,
  docOf,
  heading,
  line,
  lineWith,
  pageIds,
  quote,
  samplePage,
  table,
  website,
} from "./page-samples.ts";

// Writing on a phone: the bar over the keyboard, and what opens in the keyboard's
// place. Chromium has no keyboard to show. A story with the keyboard up is drawn in a
// window as low as one leaves it; one with a panel in a phone's whole window.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage(pageIds.plan, "Beds for next year", 50);
const phone = { globals: { viewport: { value: "phone" } } };

const beds = docOf(
  heading(1, "Along the fence"),
  line("Beans need something to climb, so they stand behind the peas."),
  bullets(["Runner beans"], ["Peas, the early ones"], ["Squash at the end"]),
  quote("Plant peas and potatoes by the first of April."),
  line("The row nearest the path is kept for what gets picked every day."),
);

/** A story of the Page with the phone's keyboard up. */
function withKeyboard(doc = beds) {
  const story = writingOn(page, doc);
  return { ...story, ...phone, parameters: { ...story.parameters, viewport: keyboardUp } };
}
const withoutKeyboard = (doc = beds) => ({ ...writingOn(page, doc), ...phone });

const becomes = (loaded: Loaded, ...expected: string[]) =>
  waitFor(() => expect(outline(serverOf(loaded, page.id).doc)).toBe(expected.join("\n")));

// ---------------------------------------------------------------- hands

/** The line that starts with these words, which stand in it as one piece. */
async function lineOf(canvas: Canvas, start: string): Promise<HTMLElement> {
  const text: HTMLElement = await textOf(canvas);
  return waitFor(() => {
    const found = [...text.querySelectorAll<HTMLElement>("p, h1, h2, h3, pre code, pre")].find(
      (each) => each.textContent.startsWith(start),
    );
    if (!found) throw new Error(`No line starts with ${start}`);
    return found;
  });
}
const caretAfter = async (canvas: Canvas, start: string) =>
  caretIn(await lineOf(canvas, start), start.length);

/** Selects these letters of a line. */
async function select(canvas: Canvas, start: string, words: string): Promise<void> {
  const element = await lineOf(canvas, start);
  const letters = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  while (letters.nextNode()) {
    const node = letters.currentNode as Text;
    const at = node.data.indexOf(words);
    if (at === -1) continue;
    (await textOf(canvas)).focus();
    document.getSelection()!.setBaseAndExtent(node, at, node, at + words.length);
    return;
  }
}

const bar = (canvas: Canvas) => canvas.findByRole("toolbar", { name: "Writing" });
const selectedBar = (canvas: Canvas) => canvas.findByRole("toolbar", { name: "Selected text" });
const tool = (canvas: Canvas, name: string | RegExp) => canvas.findByRole("button", { name });
const panel = async (canvas: Canvas, name: string) =>
  within(await canvas.findByRole("group", { name }));
const labels = (box: HTMLElement) =>
  within(box)
    .getAllByRole("button")
    .map((each) => each.getAttribute("aria-label") ?? each.textContent);
const marked = async (canvas: Canvas) =>
  [...(await textOf(canvas)).querySelectorAll("[data-marked]")].map((each) => each.textContent);

const heights = (elements: HTMLElement[]) => [
  ...new Set(elements.map((each) => each.getBoundingClientRect().height)),
];

const caret = () => document.getSelection()!.getRangeAt(0);
/** Resolves once this can be seen whole between the top bar and the one at the foot. */
async function isInSight(canvas: Canvas, element: () => Element | Range | null): Promise<void> {
  await waitFor(() => {
    const seen = canvas.getByRole("main").getBoundingClientRect();
    const { top, bottom } = element()!.getBoundingClientRect();
    void expect(top).toBeGreaterThanOrEqual(seen.top);
    void expect(bottom).toBeLessThanOrEqual(seen.bottom);
  });
}

// ---------------------------------------------------------------- the bar

/** It stands on the keyboard while the text is written in, and at no other time. */
export const TheBar = meta.story({
  ...withKeyboard(),
  play: async ({ canvas }) => {
    await textOf(canvas);
    await expect(canvas.queryByRole("toolbar")).toBeNull();
    (await titleOf(canvas)).focus();
    await expect(canvas.queryByRole("toolbar")).toBeNull();
    await caretAfter(canvas, "The row nearest");
    const shown = await bar(canvas);
    await expect(labels(shown)).toEqual([
      "Add a block",
      "Link to",
      "Add a photo or a file",
      "This block",
      "Undo",
      "Redo",
      "Put the keyboard away",
    ]);
    const { height, bottom } = shown.getBoundingClientRect();
    await expect([height, bottom]).toEqual([48, window.innerHeight]);
    await isInSight(canvas, caret);
  },
});

/**
 * A tap puts the caret in the text, and the bar takes its room before the editor has read
 * where: the line that was tapped is in sight all the same.
 */
export const TheBarBeforeTheCaretIsRead = TheBar.extend({
  play: async ({ canvas }) => {
    const main = await canvas.findByRole("main");
    const tapped = await lineOf(canvas, "The row nearest");
    const tap = new AbortController();
    window.addEventListener("selectionchange", (event) => event.stopImmediatePropagation(), {
      capture: true,
      signal: tap.signal,
    });
    // The editor puts its own caret back 20 ms after it got the focus, had it read none by then.
    const { setTimeout } = window;
    window.setTimeout = ((run: () => void, ms = 0) =>
      setTimeout(run, ms + 1000)) as typeof window.setTimeout;
    caretIn(tapped, "The row nearest".length);
    window.setTimeout = setTimeout;
    const height = main.clientHeight;
    await waitFor(() => expect(main.clientHeight).toBeLessThan(height));
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    tap.abort();
    document.dispatchEvent(new Event("selectionchange"));
    await isInSight(canvas, caret);
    await expect(tapped.contains(caret().startContainer)).toBe(true);
  },
});

/** With words selected: their kind, their looks and a link. Nothing covers the words. */
export const SelectedText = meta.story({
  ...withKeyboard(),
  play: async ({ canvas }) => {
    await select(canvas, "Beans need", "something to climb");
    const shown = await selectedBar(canvas);
    await expect(labels(shown)).toEqual([
      "Turn into, now Text",
      "Bold",
      "Italic",
      "Strikethrough",
      "Highlight",
      "Code",
      "Link",
      "Ask Claude about this",
    ]);
    const { height, bottom } = shown.getBoundingClientRect();
    await expect([height, bottom]).toEqual([48, window.innerHeight]);
    await expect(canvas.getAllByRole("toolbar")).toHaveLength(1);
  },
});

/** Each does what it says to the selected words, which stay selected. */
export const LooksAndKind = meta.story({
  ...withKeyboard(docOf(line("Beans need something to climb."), line("Peas too."))),
  play: async ({ canvas, loaded, userEvent }) => {
    await select(canvas, "Beans need", "something");
    await userEvent.click(await tool(canvas, "Bold"));
    await expect(await tool(canvas, "Bold")).toHaveAttribute("aria-pressed", "true");
    await expect(await textOf(canvas)).toHaveFocus();
    await expect(document.getSelection()!.toString()).toBe("something");
    await userEvent.click(await tool(canvas, "Turn into, now Text"));
    const kinds = await panel(canvas, "Turn into");
    await expect(kinds.getAllByRole("button")).toHaveLength(15);
    await userEvent.click(kinds.getByRole("button", { name: "Checklist" }));
    await becomes(loaded, "[ ] Beans need something to climb.", "Peas too.");
    // The keyboard is back, with the words still selected.
    await expect(await textOf(canvas)).toHaveFocus();
    await expect(await tool(canvas, "Turn into, now Checklist")).toBeVisible();
    await expect(document.getSelection()!.toString()).toBe("something");
  },
});

/** The kinds a block of selected words can be, in the keyboard's place. */
export const TheKindsPanel = meta.story({
  ...withoutKeyboard(),
  play: async ({ canvas, userEvent }) => {
    await select(canvas, "Peas, the", "early");
    await userEvent.click(await tool(canvas, "Turn into, now Bullets"));
    const kinds = await panel(canvas, "Turn into");
    await expect(kinds.getByRole("button", { name: "Bullets" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(heights(kinds.getAllByRole("button"))).toEqual([48]);
    await expect(await marked(canvas)).toEqual(["Peas, the early ones"]);
  },
});

/** With the kinds open the looks go on working on the words, which stay selected, and look it. */
export const BoldWithTheKindsOpen = meta.story({
  ...withoutKeyboard(),
  play: async ({ canvas, userEvent }) => {
    await select(canvas, "Peas, the", "early");
    await userEvent.click(await tool(canvas, "Turn into, now Bullets"));
    await panel(canvas, "Turn into");
    const written = await textOf(canvas);
    const look = () => [...written.querySelectorAll(".words-held")].map((each) => each.textContent);
    await expect(look()).toEqual(["early"]);
    await userEvent.click(await tool(canvas, "Bold"));
    await expect(await tool(canvas, "Bold")).toHaveAttribute("aria-pressed", "true");
    await expect(written.querySelector("strong")).toHaveTextContent("early");
    await expect(look()).toEqual(["early"]);
    await panel(canvas, "Turn into");
  },
});

/** Its Close is the way out without an address; the words stay selected. */
export const LeavingTheAddress = meta.story({
  ...withKeyboard(
    docOf(lineWith("Ask ", website("the seed shop", "https://seeds.example/"), " for the peas.")),
  ),
  play: async ({ canvas, userEvent }) => {
    await select(canvas, "Ask", "seed");
    await userEvent.click(await tool(canvas, "Link"));
    const field = await canvas.findByRole("textbox", { name: "Address" });
    // All of it is in the one line of the bar.
    const box = field.closest<HTMLElement>("[role=group]")!;
    await expect(box.getBoundingClientRect().height).toBe(48);
    await userEvent.click(within(box).getByRole("button", { name: "Close" }));
    await expect(canvas.queryByRole("textbox", { name: "Address" })).toBeNull();
    await expect(await textOf(canvas)).toHaveFocus();
    await expect(document.getSelection()!.toString()).toBe("seed");
    await expect(await selectedBar(canvas)).toBeVisible();
  },
});

/** Where some words lead is typed in the bar. */
export const TheAddressOfALink = meta.story({
  ...withKeyboard(docOf(line("Ask the seed shop for the early ones."), line("Peas too."))),
  play: async ({ canvas, loaded, userEvent }) => {
    await select(canvas, "Ask", "the seed shop");
    await userEvent.click(await tool(canvas, "Link"));
    const field = await canvas.findByRole("textbox", { name: "Address" });
    await expect(field).toHaveFocus();
    const box = field.closest<HTMLElement>("[role=group]")!;
    await expect(box.getBoundingClientRect().bottom).toBe(window.innerHeight);
    await userEvent.keyboard("seeds.example{Enter}");
    const link = await within(await textOf(canvas)).findByRole("link", { name: "the seed shop" });
    await expect(link).toHaveAttribute("href", "https://seeds.example/");
    await expect(await textOf(canvas)).toHaveFocus();
    await becomes(loaded, "Ask the seed shop for the early ones.", "Peas too.");
  },
});

/** One word of a link is enough to change or remove all of it: no pointer can rest on it here. */
export const ALinkChanged = meta.story({
  ...withKeyboard(
    docOf(lineWith("Ask ", website("the seed shop", "https://seeds.example/"), " for the peas.")),
  ),
  play: async ({ canvas, userEvent }) => {
    await select(canvas, "Ask", "seed");
    await expect(await tool(canvas, "Link")).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(await tool(canvas, "Link"));
    await expect(await canvas.findByRole("textbox", { name: "Address" })).toHaveValue(
      "https://seeds.example/",
    );
    await userEvent.click(canvas.getByRole("button", { name: "Remove" }));
    await waitFor(async () => expect(within(await textOf(canvas)).queryByRole("link")).toBeNull());
  },
});

// ---------------------------------------------------------------- "+"

/** "+" opens the kinds of block where the keyboard was. */
export const AddingABlock = meta.story({
  ...withoutKeyboard(),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "The row nearest the path");
    await userEvent.click(await tool(canvas, "Add a block"));
    const kinds = await panel(canvas, "Add a block");
    await expect(kinds.getAllByRole("button")).toHaveLength(33);
    await expect(heights(kinds.getAllByRole("button"))).toEqual([48]);
    await expect(await tool(canvas, "Add a block")).toHaveAttribute("aria-expanded", "true");
    // The keyboard is away, and the place of the caret still shows.
    await expect(await textOf(canvas)).not.toHaveFocus();
    await isInSight(canvas, () => document.querySelector(".caret-held"));
  },
});

/** A tap makes the block below the caret's, or in the place of an empty one, and the person writes on in it. */
export const BlocksAdded = meta.story({
  ...withoutKeyboard(docOf(bullets(["Beans"], ["Peas"]), line("Water them."))),
  play: async ({ canvas, loaded, userEvent }) => {
    const add = async (name: string) => {
      await userEvent.click(await tool(canvas, "Add a block"));
      const kinds = await panel(canvas, "Add a block");
      await userEvent.click(kinds.getByRole("button", { name }));
      await expect(await textOf(canvas)).toHaveFocus();
      await expect(canvas.queryByRole("group", { name: "Add a block" })).toBeNull();
    };
    await caretAfter(canvas, "Beans");
    await add("Bullets");
    await userEvent.keyboard("Squash");
    await becomes(loaded, "- Beans", "- Squash", "- Peas", "Water them.");
    await add("Large heading");
    await userEvent.keyboard("Next");
    await becomes(loaded, "- Beans", "- Squash", "# Next", "- Peas", "Water them.");
    await caretAfter(canvas, "Water");
    await add("Text");
    await add("Quote");
    await userEvent.keyboard("Early");
    await add("Divider");
    await userEvent.keyboard("End");
    await becomes(
      loaded,
      "- Beans",
      "- Squash",
      "# Next",
      "- Peas",
      "Water them.",
      "> Early",
      "---",
      "End",
    );
    await userEvent.click(await tool(canvas, "Undo"));
    await expect(await textOf(canvas)).toHaveFocus();
  },
});

// ---------------------------------------------------------------- "⠿"

/** What can be done to the block the caret is in, which is marked. An item goes in and out too. */
export const ThisBlock = meta.story({
  ...withoutKeyboard(),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "Peas, the early");
    await userEvent.click(await tool(canvas, "This block"));
    const box = await canvas.findByRole("group", { name: "This block" });
    await expect(labels(box)).toEqual([
      "Move up",
      "Move down",
      "Indent",
      "OutdentIt's all the way out.",
      "Turn into",
      "Put in a card",
      "Duplicate",
      "Copy link",
      "Copy and sync",
      "Move to…",
      "Ask Claude",
      "Delete",
    ]);
    await expect(heights(within(box).getAllByRole("button"))).toEqual([48]);
    // Undo brings a deleted block back, so it isn't red.
    const colour = (name: string) => getComputedStyle(within(box).getByText(name)).color;
    await expect(colour("Delete")).toBe(colour("Duplicate"));
    await expect(await marked(canvas)).toEqual(["Peas, the early ones"]);
    await isInSight(canvas, () => document.querySelector("[data-marked]"));
  },
});

/** It stays open, so that a block goes up as often as "Move up" is tapped, in sight all the way. */
export const MovedUpAgainAndAgain = meta.story({
  ...withoutKeyboard(
    docOf(
      ...Array.from({ length: 24 }, (_, at) => line(`Row ${"ABCDEFGHIJKLMNOPQRSTUVWXYZ"[at]}`)),
    ),
  ),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Row X");
    await userEvent.click(await tool(canvas, "This block"));
    const box = await panel(canvas, "This block");
    const up = () => box.getByRole("button", { name: /^Move up/ });
    await expect(box.getByRole("button", { name: /^Move down/ })).toHaveTextContent(
      "It's at the bottom.",
    );
    for (let times = 0; times < 23; times += 1) await userEvent.click(up());
    await expect(await marked(canvas)).toEqual(["Row X"]);
    await isInSight(canvas, () => document.querySelector("[data-marked]"));
    await expect(up()).toHaveTextContent("It's at the top.");
    await waitFor(() =>
      expect(outline(serverOf(loaded, page.id).doc)).toMatch(/^Row X\nRow A\nRow B/),
    );
    // Shut, the caret is where it was in the block.
    await userEvent.click(await tool(canvas, "This block"));
    await expect(await textOf(canvas)).toHaveFocus();
    await userEvent.keyboard("!");
    await waitFor(() => expect(outline(serverOf(loaded, page.id).doc)).toMatch(/^Row X!\nRow A/));
  },
});

/** An item goes under the one above it and back out, with what is in it. */
export const InAndOut = meta.story({
  ...withoutKeyboard(docOf(bullets(["One"], ["Two", bullets(["Three"])], ["Four"]))),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Tw");
    await userEvent.click(await tool(canvas, "This block"));
    const box = await panel(canvas, "This block");
    const row = (name: RegExp) => box.getByRole("button", { name });
    await userEvent.click(row(/^Indent/));
    await becomes(loaded, "- One", "  - Two", "    - Three", "- Four");
    await expect(await marked(canvas)).toEqual(["TwoThree"]);
    await expect(row(/^Indent/)).toHaveTextContent("No item above it.");
    await userEvent.click(row(/^Outdent/));
    await becomes(loaded, "- One", "- Two", "  - Three", "- Four");
    await expect(await marked(canvas)).toEqual(["TwoThree"]);
    await userEvent.click(await tool(canvas, "Undo"));
    await becomes(loaded, "- One", "  - Two", "    - Three", "- Four");
    await expect(box.getByRole("button", { name: "Duplicate" })).toBeVisible();
  },
});

/** Turned into other kinds and doubled it stays open; deleted, the block is gone and the person writes on. */
export const ChangedAndDeleted = meta.story({
  ...withoutKeyboard(docOf(line("One"), checklist(["Two", false]), line("Three"))),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Two");
    await userEvent.click(await tool(canvas, "This block"));
    const box = await panel(canvas, "This block");
    await userEvent.click(box.getByRole("button", { name: "Turn into" }));
    await expect(box.getByRole("button", { name: "Checklist" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(box.getByRole("button", { name: "Large heading" }));
    await becomes(loaded, "One", "# Two", "Three");
    await userEvent.click(box.getByRole("button", { name: "Numbers" }));
    await becomes(loaded, "One", "1. Two", "Three");
    await userEvent.click(box.getByRole("button", { name: "Back" }));
    await userEvent.click(box.getByRole("button", { name: "Duplicate" }));
    await becomes(loaded, "One", "1. Two", "2. Two", "Three");
    await expect(await marked(canvas)).toEqual(["Two"]);
    await userEvent.click(box.getByRole("button", { name: "Delete" }));
    await becomes(loaded, "One", "1. Two", "Three");
    await expect(canvas.queryByRole("group", { name: "This block" })).toBeNull();
    await expect(await textOf(canvas)).toHaveFocus();
  },
});

/** The ways out of a panel: its button, Esc, a tap on the title, and the button that puts the keyboard away. */
export const OutOfAPanel = meta.story({
  ...withoutKeyboard(),
  play: async ({ canvas, userEvent }) => {
    const text = await textOf(canvas);
    const open = async () => {
      await caretAfter(canvas, "Peas");
      await userEvent.click(await tool(canvas, "This block"));
      await panel(canvas, "This block");
    };
    const isShut = async () => {
      await waitFor(() => expect(canvas.queryByRole("group", { name: "This block" })).toBeNull());
      await expect(await marked(canvas)).toEqual([]);
    };
    await open();
    // From one to the other.
    await userEvent.click(await tool(canvas, "Add a block"));
    await panel(canvas, "Add a block");
    await isShut();
    await userEvent.click(await tool(canvas, "This block"));
    await userEvent.keyboard("{Escape}");
    await isShut();
    await expect(text).toHaveFocus();
    // A tap in the text: the caret is where it was tapped, also in the marked block.
    for (const start of ["Squash", "Peas"]) {
      await open();
      await caretAfter(canvas, start);
      await fireEvent.click(await lineOf(canvas, start));
      await isShut();
      await expect(text).toHaveFocus();
      await userEvent.keyboard("!");
      await expect(await lineOf(canvas, `${start}!`)).toBeVisible();
    }
    await open();
    await userEvent.click(await titleOf(canvas));
    await isShut();
    await expect(canvas.queryByRole("toolbar")).toBeNull();
    await open();
    await userEvent.click(await tool(canvas, "Put the keyboard away"));
    await isShut();
    await expect(text).not.toHaveFocus();
    await expect(canvas.queryByRole("toolbar")).toBeNull();
  },
});

// ---------------------------------------------------------------- the keyboard's place

const whole = { width: 360, height: 780 };
const aboveTheKeyboard = { width: 360, height: 430 };

const resize = async (size: { width: number; height: number }) => {
  await globalThis.loomSetSize!(size);
  await waitFor(() => expect(window.innerHeight).toBe(size.height));
};

/**
 * As the keyboard comes and goes, played with the window's height. The panel is as high as
 * the keyboard was, the bar stays where it is, and so does the caret.
 */
export const InTheKeyboardsPlace = meta.story({
  ...withoutKeyboard(
    docOf(
      ...Array.from({ length: 24 }, (_, at) => line(`Row ${"ABCDEFGHIJKLMNOPQRSTUVWXYZ"[at]}`)),
    ),
  ),
  play: async ({ canvas, userEvent }) => {
    // Storybook's own window has a size of its own.
    if (!globalThis.loomSetSize) return;
    const top = () => canvas.getByRole("toolbar").getBoundingClientRect().top;
    const height = (name: string) =>
      canvas.getByRole("group", { name }).getBoundingClientRect().height;
    await caretAfter(canvas, "Row M");
    await resize(aboveTheKeyboard);
    const row = await lineOf(canvas, "Row M");
    await isInSight(canvas, () => row);
    await expect(top()).toBe(430 - 48);
    // The keyboard is still there, then gone.
    await userEvent.click(await tool(canvas, "This block"));
    await waitFor(() => expect(height("This block")).toBe(0));
    await expect(top()).toBe(430 - 48);
    await resize(whole);
    await waitFor(() => expect(height("This block")).toBe(350));
    await expect(top()).toBe(430 - 48);
    await isInSight(canvas, () => document.querySelector("[data-marked]"));
    // The other panel is as high.
    await userEvent.click(await tool(canvas, "Add a block"));
    await waitFor(() => expect(height("Add a block")).toBe(350));
    await isInSight(canvas, () => document.querySelector(".caret-held"));
    // Back to writing: the keyboard comes up again.
    await userEvent.click(await tool(canvas, "Add a block"));
    await resize(aboveTheKeyboard);
    await isInSight(canvas, () => row);
    await waitFor(() => expect(top()).toBe(430 - 48));
    // A window that got lower for another reason leaves the panel its room.
    await userEvent.click(await tool(canvas, "This block"));
    await waitFor(() => expect(height("This block")).toBeGreaterThan(200), { timeout: 3000 });
    await isInSight(canvas, () => document.querySelector("[data-marked]"));
    await resize(whole);
    await waitFor(() => expect(height("This block")).toBe(272));
    // How far all this has scrolled goes by its pace, which a picture can't show.
    row.scrollIntoView({ block: "center" });
  },
});

// ---------------------------------------------------------------- "@"

/** The Pages to link stand over the bar, with a Close. */
export const LinkingAPage = meta.story({
  ...withKeyboard(),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "Beans need something to climb");
    await userEvent.click(await tool(canvas, "Link to"));
    const list = await screen.findByRole("listbox", { name: "Link to" });
    const { top } = (await bar(canvas)).getBoundingClientRect();
    await expect(list.getBoundingClientRect().bottom).toBeLessThanOrEqual(top);
    await expect(canvas.getByRole("button", { name: "Close" })).toBeVisible();
    await expect(await textOf(canvas)).toHaveFocus();
    await isInSight(canvas, caret);
  },
});

/** A tap puts the link in. Close takes back what the button put in, and leaves what was typed. */
export const APageLinked = meta.story({
  ...withKeyboard(docOf(line("See"))),
  play: async ({ canvas, loaded, userEvent }) => {
    const doc = () => serverOf(loaded, page.id).doc;
    await caretAfter(canvas, "See");
    await userEvent.click(await tool(canvas, "Link to"));
    await userEvent.keyboard("rea");
    await waitFor(() => expect(doc().textContent).toBe("See @rea"));
    await userEvent.click(await canvas.findByRole("button", { name: "Close" }));
    await expect(screen.queryByRole("listbox")).toBeNull();
    // The words stay a word on from what stands there.
    await waitFor(() => expect(doc().textContent).toBe("See rea"));
    await userEvent.keyboard("{Backspace}{Backspace}{Backspace}{Backspace}");
    await userEvent.click(await tool(canvas, "Link to"));
    await waitFor(() => expect(doc().textContent).toBe("See @"));
    await userEvent.click(await canvas.findByRole("button", { name: "Close" }));
    await waitFor(() => expect(doc().textContent).toBe("See"));
    await userEvent.keyboard(" @rea");
    await userEvent.click(await canvas.findByRole("button", { name: "Close" }));
    await waitFor(() => expect(doc().textContent).toBe("See @rea"));
    await userEvent.keyboard("{Backspace}{Backspace}{Backspace}{Backspace}");
    await userEvent.click(await tool(canvas, "Link to"));
    await userEvent.click(await screen.findByRole("option", { name: "Reading list" }));
    await expect(
      await within(await textOf(canvas)).findByRole("link", { name: "Reading list" }),
    ).toBeVisible();
    await expect(await textOf(canvas)).toHaveFocus();
    // The list may have scrolled it by a few pixels, which goes by its pace.
    canvas.getByRole("main").scrollTop = 0;
  },
});

// ---------------------------------------------------------------- a table, and code

const sown = docOf(
  line("What goes where:"),
  table(["Bed", "Sown"], ["Beans", "In May"], ["Peas", "In March"]),
);

/** Writing in a table's cell. */
export const ATable = meta.story({
  ...withKeyboard(sown),
  play: async ({ canvas }) => {
    await caretAfter(canvas, "In May");
    await bar(canvas);
    await isInSight(canvas, caret);
  },
});

/** Its rows and columns are in "⠿", about the marked cell. */
export const ATablesPanel = meta.story({
  ...withoutKeyboard(sown),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "In May");
    await userEvent.click(await tool(canvas, "This block"));
    const box = await canvas.findByRole("group", { name: "This block" });
    await expect(labels(box).slice(0, 7)).toEqual([
      "Add a row below",
      "Add a column after",
      "Remove this row",
      "Remove this column",
      "Move row up",
      "Move row down",
      "Move column left",
    ]);
    // One that says why it can't be done now may take a second line.
    await expect(Math.min(...heights(within(box).getAllByRole("button")))).toBe(48);
    await expect(await marked(canvas)).toEqual([expect.stringContaining("Peas"), "In May"]);
  },
});

/** Rows and columns come and go while the panel stays; with the last of them the table does. */
export const RowsAndColumns = meta.story({
  ...withoutKeyboard(docOf(table(["Bed"], ["Beans"]), line("End"))),
  play: async ({ canvas, loaded, userEvent }) => {
    const cells = (...expected: string[]) =>
      waitFor(() => {
        const rows: string[] = [];
        serverOf(loaded, page.id).doc.firstChild!.forEach((row) =>
          rows.push([...row.children].map((cell) => cell.textContent || "·").join(" ")),
        );
        void expect(rows).toEqual(expected);
      });
    await caretAfter(canvas, "Beans");
    await userEvent.click(await tool(canvas, "This block"));
    const box = await panel(canvas, "This block");
    const tap = (name: string) => userEvent.click(box.getByRole("button", { name }));
    await tap("Add a row below");
    await tap("Add a column after");
    await cells("Bed ·", "Beans ·", "· ·");
    await tap("Remove this row");
    await cells("Bed ·", "· ·");
    await tap("Remove this column");
    await cells("·", "·");
    await tap("Remove this row");
    await tap("Remove this row");
    await becomes(loaded, "End");
    await expect(canvas.queryByRole("group", { name: "This block" })).toBeNull();
    await expect(await textOf(canvas)).toHaveFocus();
  },
});

/** Writing in code, which takes no links and no looks. "+" goes on below it. */
export const CodeWithTheBar = meta.story({
  ...withKeyboard(
    docOf(line("The first day:"), code("ts", "const beans = row(1);", "sow(beans);")),
  ),
  play: async ({ canvas, loaded, userEvent }) => {
    const pre = (await textOf(canvas)).querySelector("pre")!;
    (await textOf(canvas)).focus();
    document.getSelection()!.collapse(pre.querySelector("code") ?? pre, 0);
    await expect(await tool(canvas, "Link to")).toBeDisabled();
    await userEvent.click(await tool(canvas, "Add a block"));
    await userEvent.click(
      (await panel(canvas, "Add a block")).getByRole("button", { name: "Text" }),
    );
    await userEvent.keyboard("Then water.");
    await waitFor(() =>
      expect(outline(serverOf(loaded, page.id).doc)).toMatch(/sow\(beans\);\nThen water\.$/),
    );
    document.getSelection()!.collapse(pre.querySelector("code") ?? pre, 0);
    await expect(await tool(canvas, "Link to")).toBeDisabled();
  },
});

/** A divider has no caret: a tap holds it, and "⠿" moves or deletes it. */
export const ADivider = meta.story({
  ...withoutKeyboard(docOf(line("One"), divider, line("Two"))),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "On");
    await userEvent.keyboard("{Escape}{ArrowDown}");
    await userEvent.click(await tool(canvas, "This block"));
    const box = await canvas.findByRole("group", { name: "This block" });
    await expect(labels(box)).toEqual([
      "Move up",
      "Move down",
      "Put in a card",
      "Duplicate",
      "Copy link",
      "Copy and sync",
      "Move to…",
      "Ask Claude",
      "Delete",
    ]);
    await userEvent.click(within(box).getByRole("button", { name: "Move up" }));
    await becomes(loaded, "---", "One", "Two");
    await userEvent.click(within(box).getByRole("button", { name: "Delete" }));
    await becomes(loaded, "One", "Two");
  },
});

/** A tablet is written on in the same way: a finger reaches nothing beside a block there either. */
export const OnATablet = meta.story({
  ...writingOn(page, beds),
  globals: { viewport: { value: "tablet" } },
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "Peas, the early");
    await userEvent.click(await tool(canvas, "This block"));
    await panel(canvas, "This block");
    await expect(await marked(canvas)).toEqual(["Peas, the early ones"]);
  },
});

/** Asked for, the field for the address takes the bar's place. Not an address, it says so. */
export const TypingAnAddress = meta.story({
  ...withKeyboard(),
  play: async ({ canvas, userEvent }) => {
    await select(canvas, "Beans need", "something to climb");
    await userEvent.click(await tool(canvas, "Link"));
    await userEvent.keyboard("trellis{Enter}");
    await expect(await canvas.findByRole("alert")).toBeVisible();
    await expect(canvas.getByRole("main").scrollWidth).toBe(360);
  },
});

/** A tap keeps the focus in the text: a press on the bar doesn't take it. */
export const TheFocusStays = meta.story({
  ...withKeyboard(),
  play: async ({ canvas }) => {
    await caretAfter(canvas, "Peas");
    for (const button of within(await bar(canvas)).getAllByRole("button")) {
      // Not prevented, the browser would move the focus, and the keyboard would go.
      await expect(fireEvent.mouseDown(button)).toBe(false);
    }
  },
});

const germanPhone = { language: "de-DE", ...phone.globals };

/** What can be done to a block, in German: the longest words the two columns have to hold. */
export const ThisBlockInGerman = meta.story({
  ...withoutKeyboard(),
  globals: germanPhone,
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "Peas, the early");
    await userEvent.click(await tool(canvas, "Dieser Block"));
    const box = await canvas.findByRole("group", { name: "Dieser Block" });
    await expect(labels(box)).toEqual([
      "Nach oben",
      "Nach unten",
      "Einrücken",
      "AusrückenWeiter ausrücken geht nicht.",
      "Umwandeln in",
      "In eine Karte setzen",
      "Duplizieren",
      "Link kopieren",
      "Synchron kopieren",
      "Verschieben nach …",
      "Claude fragen",
      "Löschen",
    ]);
  },
});

/** The kinds of block to add, in German. */
export const AddingABlockInGerman = meta.story({
  ...withoutKeyboard(),
  globals: germanPhone,
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "Peas, the early");
    await userEvent.click(await tool(canvas, "Block hinzufügen"));
    const box = await canvas.findByRole("group", { name: "Block hinzufügen" });
    await expect(within(box).getByText("Ansicht einer Datenbank")).toBeVisible();
  },
});
