import { applyTheme } from "@loom/ui/lib/document-theme";
import { loomTheme, shippedThemes } from "@loom/ui/lib/theme";
import { expect, fireEvent, fn, screen, waitFor, within } from "storybook/test";
import {
  caretIn,
  openMenu,
  serverOf,
  textOf,
  writingOn,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
import { hasMadeRoom } from "../../.storybook/pointer.ts";
import preview from "../../.storybook/preview.tsx";
import { showPassage } from "../palette/passage-to-show.ts";
import { step } from "../shell/trail.ts";
import {
  bullets,
  callout,
  code,
  divider,
  docOf,
  line,
  pageIds,
  samplePage,
  table,
} from "./page-samples.ts";

// Callouts, code and tables: each as it stands in a Page, its own menu, and its keys.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage(pageIds.plan, "Beds for next year", 50);
const phone = { viewport: { value: "phone" } };

/** Each block with its kind: code whole, a table by its rows, the rest by its lines. */
function outline(loaded: Loaded): string[] {
  const found: string[] = [];
  serverOf(loaded, page.id).doc.forEach((node) => {
    const { name } = node.type;
    if (name === "table") {
      node.forEach((row) => {
        const cells = [...row.children].map((cell) => cell.textContent);
        found.push(`| ${cells.join(" | ")} |`);
      });
    } else if (name === "codeBlock") {
      found.push(`${node.attrs["language"] ?? "code"}: ${node.textContent}`);
    } else if (name === "callout") {
      const lines = [...node.children].map((each) => each.textContent);
      found.push(`${node.attrs["icon"]} ${lines.join(" / ")}`);
    } else found.push(name === "paragraph" ? node.textContent : `${name}: ${node.textContent}`);
  });
  return found;
}
const becomes = (loaded: Loaded, ...expected: string[]) =>
  waitFor(() => expect(outline(loaded)).toEqual(expected));

/** The words that Search has marked on the page. */
const marked = () =>
  [...(CSS.highlights.get("found") ?? [])].map((range) => (range as Range).toString());

/** Puts the caret behind the first letters of a line. */
async function caretAfter(canvas: Canvas, start: string): Promise<void> {
  const text = await textOf(canvas);
  const [found] = await within(text).findAllByText(
    (_, each) => each?.tagName === "P" && each.textContent!.startsWith(start),
  );
  caretIn(found!, start.length);
}

/** The lines of the block of code. */
const codeIn = async (canvas: Canvas): Promise<HTMLPreElement> => {
  const pre = await waitFor(async () => (await textOf(canvas)).querySelector("pre")!);
  await waitFor(() => expect(pre.textContent).toBeDefined());
  return pre;
};
/** Puts the caret before the letter at `at` of the code, or selects from there on. */
async function caretInCode(canvas: Canvas, at: number, to = at): Promise<void> {
  const pre = await codeIn(canvas);
  const placeOf = (offset: number): [Node, number] => {
    const walker = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
    let left = offset;
    while (walker.nextNode()) {
      const { length } = walker.currentNode as Text;
      if (left <= length) return [walker.currentNode, left];
      left -= length;
    }
    return [pre.querySelector("[data-node-view-content] > *") ?? pre, 0];
  };
  pre.closest<HTMLElement>("[contenteditable=true]")!.focus();
  document.getSelection()!.setBaseAndExtent(...placeOf(at), ...placeOf(to));
}

const noSidewaysScroll = async (canvas: Canvas) => {
  const main = canvas.getByRole("main");
  await expect(main.scrollWidth).toBe(main.clientWidth);
};

// ---------------------------------------------------------------- callouts

const watering = docOf(
  line("Beans by the fence."),
  callout("💡", "Water early, before the sun is on the beds.", "In May twice a week is enough."),
);

/** A click on its icon opens the others. */
export const ACalloutsIcons = meta.story({
  ...writingOn(page, watering),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Change the callout's icon" }));
    const icons = await screen.findByRole("dialog", { name: "Pick an icon" });
    await expect(within(icons).getByRole("textbox", { name: "Search icons" })).toHaveFocus();
    await expect(within(icons).getAllByRole("button").length).toBeGreaterThan(40);
  },
});

/** On a phone. */
export const ACalloutsIconsOnAPhone = meta.story({
  ...writingOn(page, watering),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Change the callout's icon" }));
    await screen.findByRole("dialog", { name: "Pick an icon" });
    await noSidewaysScroll(canvas);
  },
});

/** The one picked takes its place, and the caret is back in its line. */
export const PickingAnIcon = meta.story({
  ...writingOn(page, watering),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Water early");
    const icon = () => canvas.getByRole("button", { name: "Change the callout's icon" });
    await userEvent.click(icon());
    await userEvent.keyboard("nothing by this name");
    await expect(await screen.findByText("No icon by that name.")).toBeVisible();
    await userEvent.clear(screen.getByRole("textbox", { name: "Search icons" }));
    await userEvent.keyboard("gärden");
    await userEvent.click(await screen.findByRole("button", { name: "seedling garden plant" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.keyboard(" on");
    await becomes(
      loaded,
      "Beans by the fence.",
      "🌱 Water early on, before the sun is on the beds. / In May twice a week is enough.",
    );
    await expect(icon()).toHaveTextContent("🌱");
    // Shut without a choice, it stays.
    await userEvent.click(icon());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await expect(icon()).toHaveTextContent("🌱");
    await expect(await textOf(canvas)).toHaveFocus();
  },
});

/** "/callout" makes one, Enter goes on in it and leaves it from an empty line; Backspace at its start undoes it. */
export const WritingACallout = meta.story({
  ...writingOn(page),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await textOf(canvas));
    await userEvent.keyboard("/note{Enter}One{Enter}Two{Enter}{Enter}Below");
    await becomes(loaded, "💡 One / Two", "Below");
    await caretAfter(canvas, "O");
    await userEvent.keyboard("{ArrowLeft}{Backspace}");
    await becomes(loaded, "One", "Two", "Below");
  },
});

// ---------------------------------------------------------------- code

const sowing = [
  "/** When a bed is sown, in weeks after the last frost. */",
  "export const sown = { beans: 2, peas: -4 };",
];

/** Code has the colours of the code editor. */
export const Code = meta.story({
  ...writingOn(page, docOf(line("How it is worked out:"), code("ts", ...sowing))),
  play: async ({ canvas }) => {
    const pre = await codeIn(canvas);
    await expect(await canvas.findByRole("button", { name: "Language: TypeScript" })).toBeVisible();
    const colourOf = (words: string) => getComputedStyle(within(pre).getByText(words)).color;
    await waitFor(() => expect(colourOf("export")).not.toBe(getComputedStyle(pre).color));
    await expect(new Set(["export", "2", sowing[0]!].map(colourOf)).size).toBe(3);
  },
});

/** In another theme code has that theme's colours, at once. */
export const CodeInAnotherTheme = meta.story({
  ...writingOn(page, docOf(line("How it is worked out:"), code("ts", ...sowing))),
  play: async ({ canvas }) => {
    const pre = await codeIn(canvas);
    const colour = () => getComputedStyle(within(pre).getByText("export")).color;
    await waitFor(() => expect(colour()).not.toBe(getComputedStyle(pre).color));
    const loom = colour();
    applyTheme(shippedThemes["github"]!);
    try {
      await waitFor(() => expect(colour()).not.toBe(loom));
      await expect(colour()).not.toBe(getComputedStyle(pre).color);
    } finally {
      applyTheme(loomTheme);
    }
    await waitFor(() => expect(colour()).toBe(loom));
  },
});

/**
 * Search leads to words in code, whatever their accents. They stay marked as the code
 * gets its colours, which draws it anew, until the person clicks.
 */
export const FoundInCode = meta.story({
  ...writingOn(page, docOf(line("Where to eat:"), code("ts", 'open("Café am Markt");'))),
  loaders: [async () => showPassage(step.page(page.id), "CAFE markt")],
  play: async ({ canvas, userEvent }) => {
    const pre = await codeIn(canvas);
    await waitFor(() => expect(within(pre).getByText('"Café am Markt"')).toBeVisible());
    await waitFor(() => expect(marked()).toEqual(["Café", "Markt"]));
    await userEvent.click(pre);
    await expect(marked()).toEqual([]);
    // Found again, for the picture.
    showPassage(step.page(page.id), "CAFE markt");
    await waitFor(() => expect(marked()).toEqual(["Café", "Markt"]));
  },
});

/** The languages it can be in, with a check at the one it is. */
export const TheLanguages = meta.story({
  ...writingOn(page, docOf(line("How it is worked out:"), code("ts", ...sowing))),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Language: TypeScript" }));
    const menu = within(await screen.findByRole("menu"));
    await expect(menu.getAllByRole("menuitem")).toHaveLength(18);
    await expect(menu.getByRole("menuitem", { name: "TypeScript Now" })).toBeVisible();
  },
});

/** Another language colours it anew, and the caret is back in the code. */
export const AnotherLanguage = meta.story({
  ...writingOn(page, docOf(code(null, "def sown(bed): pass"))),
  play: async ({ canvas, loaded, userEvent }) => {
    const pre = await codeIn(canvas);
    await expect(pre.querySelector("[style*=shiki]")).toBeNull();
    await caretInCode(canvas, 0);
    await userEvent.click(canvas.getByRole("button", { name: "Language: Plain text" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Python" }));
    await waitFor(() => expect(pre.querySelector("[style*=shiki]")).not.toBeNull());
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await userEvent.keyboard("async ");
    await becomes(loaded, "python: async def sown(bed): pass");
  },
});

/** Copy takes the code alone. */
export const CopyingCode = meta.story({
  ...writingOn(page, docOf(line("How it is worked out:"), code("ts", ...sowing))),
  play: async ({ canvas, userEvent }) => {
    const write = fn(async (_text: string) => {});
    const { clipboard } = navigator;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: write },
    });
    try {
      await userEvent.click(await canvas.findByRole("button", { name: "Copy" }));
      await expect(write).toHaveBeenCalledWith(sowing.join("\n"));
      const said = await screen.findByText("Code copied");
      await waitFor(() => expect(said).toBeVisible());
    } finally {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: clipboard });
    }
  },
});

/** "```" and a language make it. Tab indents and Shift+Tab takes that back, Ctrl+Enter leaves. */
export const WritingCode = meta.story({
  ...writingOn(page),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await textOf(canvas));
    await userEvent.keyboard("```ts if (dry) {{{Enter}{Tab}water();{Enter}rest();");
    await becomes(loaded, "ts: if (dry) {\n  water();\nrest();");
    // Several lines go together, each by its start.
    await caretInCode(canvas, "if (dry) {\n  wat".length, "if (dry) {\n  water();\nre".length);
    await userEvent.keyboard("{Tab}{Tab}{Shift>}{Tab}{/Shift}");
    await becomes(loaded, "ts: if (dry) {\n    water();\n  rest();");
    await userEvent.keyboard("{Shift>}{Tab}{Tab}{Tab}{/Shift}");
    await becomes(loaded, "ts: if (dry) {\nwater();\nrest();");
    // Nothing in code makes another block of it.
    await userEvent.keyboard("{ArrowRight}{Enter}# /");
    await expect(screen.queryByRole("listbox")).toBeNull();
    await userEvent.keyboard("{Control>}{Enter}{/Control}Below");
    await waitFor(() => expect(outline(loaded).at(-1)).toBe("Below"));
    await expect(outline(loaded)[0]).toContain("\n# /");
  },
});

/** Ctrl+Z right after the sign gives the plain characters back. */
export const TakingBackTheSign = meta.story({
  ...writingOn(page),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await textOf(canvas));
    await userEvent.keyboard("``` ");
    await codeIn(canvas);
    await userEvent.keyboard("{Control>}z{/Control}!");
    await becomes(loaded, "``` !");
  },
});

/** Its lines become blocks and back, and the caret stays at its word. */
export const CodeTurned = meta.story({
  ...writingOn(page, docOf(code(null, "One", "", "Three"), bullets(["Four"], ["Five"]))),
  play: async ({ canvas, loaded, userEvent }) => {
    const turnInto = async (kind: string) => {
      await userEvent.keyboard("{Enter}");
      await screen.findByRole("menuitem", { name: "Turn into" });
      await userEvent.keyboard("{ArrowDown}{ArrowRight}");
      await userEvent.click(await screen.findByRole("menuitem", { name: kind }));
      await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    };
    await caretInCode(canvas, "One\n\nThr".length);
    await userEvent.keyboard("{Escape}");
    await turnInto("Text");
    await becomes(loaded, "One", "", "Three", "bulletList: FourFive");
    // The three lines are marked still.
    await turnInto("Code");
    await becomes(loaded, "code: One\n\nThree", "bulletList: FourFive");
    // One block gives the caret back.
    await userEvent.keyboard("{Escape}");
    await turnInto("Callout");
    await userEvent.keyboard("-");
    await becomes(loaded, "💡 One /  / Thr-ee", "bulletList: FourFive");
  },
});

const longLine = `const address = "https://garden.example/beds?${Array.from({ length: 12 }, (_, at) => `row${at}=beans`).join("&")}";`;

/** A long line scrolls inside its block, and the Page stays as it is. */
export const ALongLineOfCode = meta.story({
  ...writingOn(page, docOf(line("The whole address:"), code("ts", longLine, "open(address);"))),
  play: async ({ canvas }) => {
    const pre = await codeIn(canvas);
    await expect(pre.scrollWidth).toBeGreaterThan(pre.clientWidth);
    await noSidewaysScroll(canvas);
  },
});

/** On a phone. */
export const ALongLineOfCodeOnAPhone = meta.story({
  ...writingOn(page, docOf(line("The whole address:"), code("ts", longLine, "open(address);"))),
  globals: phone,
  play: async ({ canvas }) => {
    const pre = await codeIn(canvas);
    await expect(pre.scrollWidth).toBeGreaterThan(pre.clientWidth);
    await noSidewaysScroll(canvas);
  },
});

// ---------------------------------------------------------------- tables

const beds = table(["Bed", "Sown"], ["Beans", "In May"], ["Peas", "In March"]);

/** "/table" puts one in, with the caret in its first cell. Tab goes on, and makes a row at the end. */
export const WritingATable = meta.story({
  ...writingOn(page),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await textOf(canvas));
    await userEvent.keyboard("/tab{Enter}Bed{Tab}Sown{Tab}Beans{Tab}May{Tab}Peas{Tab}March");
    await becomes(loaded, "| Bed | Sown |", "| Beans | May |", "| Peas | March |", "");
    await userEvent.keyboard("{Tab}Squash{Tab}June{Shift>}{Tab}{/Shift}Mint");
    await becomes(
      loaded,
      "| Bed | Sown |",
      "| Beans | May |",
      "| Peas | March |",
      "| Mint | June |",
      "",
    );
    // A cell has lines alone.
    await userEvent.keyboard(" /");
    await expect(screen.queryByRole("listbox")).toBeNull();
  },
});

/** Its menu, with the cell it is about marked. */
export const ATablesMenu = meta.story({
  ...writingOn(page, docOf(line("What goes where:"), beds)),
  play: async ({ canvas }) => {
    await caretAfter(canvas, "Peas");
    const menu = within(await openMenu(canvas, "Peas"));
    const items = menu.getAllByRole("menuitem").map((each) => each.textContent);
    await expect(items.slice(0, 11)).toEqual([
      "Add a row below",
      "Add a column after",
      "Remove this row",
      "Remove this column",
      "Move row up",
      // What can't be done says why.
      expect.stringMatching(/^Move row down.*It's the last row\.$/),
      expect.stringMatching(/^Move column left.*It's the first column\.$/),
      "Move column right",
      "Turn into a Database",
      "Put in a card",
      "Duplicate",
    ]);
    const cell = (await textOf(canvas)).querySelector("td[data-marked]");
    await expect(cell).toHaveTextContent("Peas");
  },
});

/** With the caret elsewhere there is no cell to add to, and the menu says so. */
export const ATablesMenuFromElsewhere = meta.story({
  ...writingOn(page, docOf(line("What goes where:"), beds)),
  play: async ({ canvas }) => {
    await caretAfter(canvas, "What");
    await openMenu(canvas, "Peas");
    const item = screen.getByRole("menuitem", { name: /^Add a row below/ });
    await expect(item).toHaveAttribute("aria-disabled", "true");
    await expect(item).toBeVisible();
  },
});

/** The menu adds and removes beside the marked cell. */
export const ATableChanged = meta.story({
  ...writingOn(page, docOf(beds, line("Below"))),
  play: async ({ canvas, loaded, userEvent }) => {
    const choose = async (words: string, name: string) => {
      await caretAfter(canvas, words);
      await openMenu(canvas, words);
      await userEvent.click(screen.getByRole("menuitem", { name }));
      await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    };
    await choose("Beans", "Add a row below");
    await becomes(
      loaded,
      "| Bed | Sown |",
      "| Beans | In May |",
      "|  |  |",
      "| Peas | In March |",
      "Below",
    );
    await choose("Bed", "Add a column after");
    await becomes(
      loaded,
      "| Bed |  | Sown |",
      "| Beans |  | In May |",
      "|  |  |  |",
      "| Peas |  | In March |",
      "Below",
    );
    await choose("Beans", "Remove this row");
    await choose("Sown", "Remove this column");
    await becomes(loaded, "| Bed |  |", "|  |  |", "| Peas |  |", "Below");
    // The caret stays in the table, in the cell that took the place.
    await choose("Peas", "Remove this row");
    await userEvent.keyboard("Mint");
    await becomes(loaded, "| Bed |  |", "| Mint |  |", "Below");
    // The last row takes the table along; each is a step to take back.
    await choose("Bed", "Remove this row");
    await choose("Mint", "Remove this row");
    await becomes(loaded, "Below");
    await userEvent.keyboard("{Control>}z{/Control}");
    await becomes(loaded, "| Mint |  |", "Below");
  },
});

/** The menu moves the marked cell's row and column, and the caret goes along on its words. */
export const ATablesRowsMoved = meta.story({
  ...writingOn(page, docOf(beds, line("Below"))),
  play: async ({ canvas, loaded, userEvent }) => {
    const choose = async (words: string, name: string) => {
      await caretAfter(canvas, words);
      await openMenu(canvas, words);
      await userEvent.click(screen.getByRole("menuitem", { name }));
      await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    };
    await choose("Peas", "Move row up");
    await userEvent.keyboard("!");
    await becomes(loaded, "| Bed | Sown |", "| Peas! | In March |", "| Beans | In May |", "Below");
    await choose("In March", "Move column left");
    await becomes(loaded, "| Sown | Bed |", "| In March | Peas! |", "| In May | Beans |", "Below");
    // The first row holds the names: one that comes there has them, and they become a row.
    await choose("In March", "Move row up");
    await becomes(loaded, "| In March | Peas! |", "| Sown | Bed |", "| In May | Beans |", "Below");
    const names = [...(await textOf(canvas)).querySelectorAll("th")].map((th) => th.textContent);
    await expect(names).toEqual(["In March", "Peas!"]);
    await userEvent.keyboard("{Control>}zz{/Control}");
    await becomes(loaded, "| Bed | Sown |", "| Peas! | In March |", "| Beans | In May |", "Below");
    // At its end it says why it can't go on.
    await caretAfter(canvas, "Bed");
    await openMenu(canvas, "Bed");
    await expect(screen.getByRole("menuitem", { name: /^Move row up/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  },
});

/** On a phone the block's panel moves them, about the cell the caret is in. */
export const ATablesRowsMovedOnAPhone = meta.story({
  ...writingOn(page, docOf(beds, line("Below"))),
  globals: phone,
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Peas");
    await userEvent.click(await canvas.findByRole("button", { name: "This block" }));
    const panel = within(await canvas.findByRole("group", { name: "This block" }));
    await userEvent.click(panel.getByRole("button", { name: "Move row up" }));
    await becomes(loaded, "| Bed | Sown |", "| Peas | In March |", "| Beans | In May |", "Below");
    await userEvent.click(panel.getByRole("button", { name: "Move column right" }));
    await becomes(loaded, "| Sown | Bed |", "| In March | Peas |", "| In May | Beans |", "Below");
  },
});

const tableMouse = { pointerId: 1, pointerType: "mouse", button: 0 };
/** The grip of the row or column these words are in, once the pointer rests on them. */
async function tableGrip(canvas: Canvas, words: string, name: RegExp): Promise<HTMLElement> {
  const cell = (await within(await textOf(canvas)).findByText(words)).closest("td, th")!;
  const { left, top } = cell.getBoundingClientRect();
  await fireEvent.pointerMove(cell, { ...tableMouse, clientX: left + 20, clientY: top + 10 });
  return canvas.findByRole("button", { name });
}
const [rowGrip, columnGrip] = [/^Drag to move the row/, /^Drag to move the column/];
const centerOf = (element: Element) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { clientX: left + width / 2, clientY: top + height / 2 };
};
/** Presses the grip and takes it this far. */
async function dragGrip(grip: HTMLElement, by: { x?: number; y?: number }): Promise<void> {
  const { clientX, clientY } = centerOf(grip);
  await fireEvent.pointerDown(grip, { ...tableMouse, clientX, clientY });
  for (const part of [0.5, 1]) {
    await fireEvent.pointerMove(grip, {
      ...tableMouse,
      clientX: clientX + (by.x ?? 0) * part,
      clientY: clientY + (by.y ?? 0) * part,
    });
  }
}
const partOf = async (canvas: Canvas, words: string, part: "tr" | "td, th") =>
  within(await textOf(canvas))
    .getByText(words)
    .closest(part)!;

/** The pointer on a cell shows the grips of its row and its column. */
export const ATablesGrips = meta.story({
  ...writingOn(page, docOf(line("What goes where:"), beds)),
  play: async ({ canvas }) => {
    await expect(await tableGrip(canvas, "In May", rowGrip)).toBeVisible();
    await expect(await tableGrip(canvas, "In May", columnGrip)).toBeVisible();
  },
});

/** While it is held the row is selected, and the others make room for it. */
export const ARowDragged = meta.story({
  ...writingOn(page, docOf(line("What goes where:"), beds)),
  play: async ({ canvas }) => {
    await dragGrip(await tableGrip(canvas, "Beans", rowGrip), { y: 50 });
    await hasMadeRoom(await partOf(canvas, "Peas", "tr"));
    const text = await textOf(canvas);
    // Something from outside that touches a cell leaves them selected.
    (text.querySelector("td") as HTMLElement).style.caretColor = "transparent";
    await new Promise((resolve) => setTimeout(resolve, 100));
    const selected = text.querySelectorAll(".selectedCell");
    await expect([...selected].map((each) => each.textContent)).toEqual(["Beans", "In May"]);
    // A faint copy of it follows the pointer.
    await expect(document.querySelector("[data-slot=lifted]")).toHaveTextContent("BeansIn May");
  },
});

/** Let go, it is where they made room. Esc ends a drag where it began, and a click selects. */
export const RowsAndColumnsDropped = meta.story({
  ...writingOn(page, docOf(beds, line("Below"))),
  play: async ({ canvas, loaded, userEvent }) => {
    const row = await tableGrip(canvas, "Beans", rowGrip);
    await dragGrip(row, { y: 50 });
    await hasMadeRoom(await partOf(canvas, "Peas", "tr"));
    await userEvent.keyboard("{Escape}");
    const peas = await partOf(canvas, "Peas", "tr");
    await waitFor(() => expect(getComputedStyle(peas).transform).toBe("none"));
    await fireEvent.pointerUp(row, tableMouse);
    await dragGrip(row, { y: 50 });
    await hasMadeRoom(await partOf(canvas, "Peas", "tr"));
    await fireEvent.pointerUp(row, tableMouse);
    await becomes(loaded, "| Bed | Sown |", "| Peas | In March |", "| Beans | In May |", "Below");
    const column = await tableGrip(canvas, "Sown", columnGrip);
    await dragGrip(column, { x: -400 });
    await hasMadeRoom(await partOf(canvas, "Bed", "td, th"));
    await fireEvent.pointerUp(column, tableMouse);
    await becomes(loaded, "| Sown | Bed |", "| In March | Peas |", "| In May | Beans |", "Below");
    // Selected whole, Alt and an arrow move it on.
    const again = await tableGrip(canvas, "Peas", rowGrip);
    await userEvent.click(again);
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await becomes(loaded, "| Sown | Bed |", "| In May | Beans |", "| In March | Peas |", "Below");
    await userEvent.keyboard("{Alt>}{ArrowDown}{ArrowUp}{/Alt}");
    await becomes(loaded, "| Sown | Bed |", "| In March | Peas |", "| In May | Beans |", "Below");
  },
});

/** With a whole row selected the menu shows the keys at what they do then: move the row. */
export const TheKeysOfASelectedRow = meta.story({
  ...writingOn(page, docOf(beds, line("Below"))),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await tableGrip(canvas, "Peas", rowGrip));
    const menu = within(await openMenu(canvas, "Peas"));
    const keysOf = (name: RegExp) =>
      menu.getByRole("menuitem", { name }).querySelector("[data-slot=kbd]");
    await expect(keysOf(/^Move row up/)).toBeVisible();
    await expect(keysOf(/^Move up/)).toBeNull();
  },
});

/** From the keyboard: Esc marks the table and Enter opens its menu, still about that cell. */
export const ATableFromTheKeyboard = meta.story({
  ...writingOn(page, docOf(beds, line("Below"))),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Beans");
    await userEvent.keyboard("{Escape}{Enter}");
    await screen.findByRole("menuitem", { name: "Remove this row" });
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{Enter}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await userEvent.keyboard("!");
    await becomes(loaded, "| Bed | Sown |", "| Peas! | In March |", "Below");
    // Moved whole, and never typed over once it is held.
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await becomes(loaded, "Below", "| Bed | Sown |", "| Peas! | In March |");
  },
});

/** Backspace behind a table holds it first, and typing then changes nothing. */
export const ATableHeld = meta.story({
  ...writingOn(page, docOf(beds, line("Below"), divider)),
  play: async ({ canvas, loaded, userEvent }) => {
    caretIn(await within(await textOf(canvas)).findByText("Below"), 0);
    await userEvent.keyboard("{Backspace}x");
    await becomes(
      loaded,
      "| Bed | Sown |",
      "| Beans | In May |",
      "| Peas | In March |",
      "Below",
      "horizontalRule: ",
    );
    await userEvent.keyboard("{Backspace}");
    await becomes(loaded, "Below", "horizontalRule: ");
  },
});

const wide = table(
  ["Bed", "Sown", "Planted out", "First picked", "Last picked", "Watered", "Fed", "Beside it"],
  ["Beans", "In May", "In June", "In July", "In October", "Every day", "Never", "Squash"],
  ["Peas", "In March", "In April", "In June", "In July", "Every week", "Once", "Radishes"],
);

/** Wider than the column, it scrolls by itself. */
export const AWideTable = meta.story({
  ...writingOn(page, docOf(line("What goes where:"), wide)),
  play: async ({ canvas }) => {
    const { parentElement: box } = await within(await textOf(canvas)).findByRole("table");
    await expect(box!.scrollWidth).toBeGreaterThan(box!.clientWidth);
    await noSidewaysScroll(canvas);
  },
});

/** On a phone. */
export const AWideTableOnAPhone = meta.story({
  ...writingOn(page, docOf(line("What goes where:"), wide)),
  globals: phone,
  play: async ({ canvas }) => {
    const { parentElement: box } = await within(await textOf(canvas)).findByRole("table");
    await expect(box!.scrollWidth).toBeGreaterThan(box!.clientWidth);
    await noSidewaysScroll(canvas);
  },
});

/** Below the last block a click starts a new line, also when that block is one to get stuck in. */
export const OnBelowTheLastBlock = meta.story({
  ...writingOn(page, docOf(line("Above"), beds)),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    const { left, bottom } = text.lastElementChild!.getBoundingClientRect();
    await userEvent.pointer({
      keys: "[MouseLeft]",
      target: text,
      coords: { clientX: left + 20, clientY: bottom + 60 },
    });
    await userEvent.keyboard("Below");
    await waitFor(() => expect(outline(loaded).at(-1)).toBe("Below"));
  },
});
