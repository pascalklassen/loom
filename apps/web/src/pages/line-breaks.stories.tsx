import { expect, waitFor, within } from "storybook/test";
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
import {
  bullets,
  callout,
  checklist,
  code,
  docOf,
  line,
  lineWith,
  looking,
  pageIds,
  samplePage,
  table,
} from "./page-samples.ts";

// Shift+Enter: another line in the same block.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage(pageIds.plan, "Beds for next year", 50);

const becomes = (loaded: Loaded, ...expected: string[]) =>
  waitFor(() => expect(outline(serverOf(loaded, page.id).doc)).toBe(expected.join("\n")));

const wordsIn = async (canvas: Canvas, words: string) =>
  within(await textOf(canvas)).findByText(words);
const caretAfter = async (canvas: Canvas, words: string) =>
  caretIn(await wordsIn(canvas, words), words.length);

/** A bullet, a to-do and a callout each go on under their words, with no gap and no second sign. */
export const InTheSameBlock = meta.story({
  ...writingOn(
    page,
    docOf(bullets(["Beans"], ["Peas"]), checklist(["Order seeds", false]), callout("🌧️", "Wait")),
  ),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Beans");
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}by the fence{Enter}Squash");
    await caretAfter(canvas, "Order seeds");
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}before March");
    await caretAfter(canvas, "Wait");
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}for rain");
    await becomes(
      loaded,
      "- Beans\nby the fence",
      "- Squash",
      "- Peas",
      "[ ] Order seeds\nbefore March",
      "Wait\nfor rain",
    );
    const [first] = within(await textOf(canvas)).getAllByRole("listitem");
    await expect(first!.getBoundingClientRect().height).toBeGreaterThan(40);
    // Backspace at the start of a line takes the break, and Ctrl+Z brings it back.
    await userEvent.keyboard("{Backspace>8/}{Backspace}");
    await becomes(
      loaded,
      "- Beans\nby the fence",
      "- Squash",
      "- Peas",
      "[ ] Order seeds\nbefore March",
      "Wait",
    );
  },
});

/** What is bold goes on so. In a cell and in code it is the line that Enter makes. */
export const WhereItStands = meta.story({
  ...writingOn(
    page,
    docOf(
      lineWith(looking("Never", "bold")),
      table(["Bed", "What"], ["Fence", "Beans"]),
      code(null, "sow()"),
    ),
  ),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Never");
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}at noon");
    await expect((await wordsIn(canvas, "at noon")).localName).toBe("strong");
    await caretAfter(canvas, "Fence");
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}north");
    await caretAfter(canvas, "sow()");
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}water()");
    await waitFor(() =>
      expect(serverOf(loaded, page.id).text).toBe(
        "Never\nat noon\nBed\nWhat\nFence\nnorth\nBeans\nsow()\nwater()",
      ),
    );
    const cell = serverOf(loaded, page.id).doc.child(1).child(1).child(0);
    await expect(cell.childCount).toBe(2);
  },
});

/** The list that "/" opened closes, and "/" at the start of the next line opens one again. */
export const WithTheListOpen = meta.story({
  ...writingOn(page, docOf(line("Beans"))),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "Beans");
    await userEvent.keyboard(" /he");
    await canvas.findByRole("listbox", { name: "Add a block" });
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
    await waitFor(() => expect(canvas.queryByRole("listbox")).toBeNull());
    await userEvent.keyboard("/");
    await canvas.findByRole("listbox", { name: "Add a block" });
  },
});

/** Copied within Loom it stays one block, also from Markdown; other programs' words get their lines. */
export const CopiedAndPasted = meta.story({
  ...writingOn(page, docOf(line("Beans"), line("Below"))),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Beans");
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}Peas{Escape}");
    const clipboardData = new DataTransfer();
    const event = new ClipboardEvent("copy", { clipboardData, bubbles: true, cancelable: true });
    (await textOf(canvas)).dispatchEvent(event);
    await expect(clipboardData.getData("text/plain")).toBe("Beans\nPeas");
    await caretAfter(canvas, "Below");
    await userEvent.keyboard("{Enter}");
    await paste(canvas, clipboardData);
    await becomes(loaded, "Beans\nPeas", "Below", "Beans\nPeas");
    await userEvent.keyboard("{Enter}");
    await paste(canvas, { "text/plain": "- Squash<br>last\n- **Corn**\\\nfirst" });
    await becomes(loaded, "Beans\nPeas", "Below", "Beans\nPeas", "- Squash\nlast", "- Corn\nfirst");
  },
});
