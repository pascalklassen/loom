import { orpc } from "../rpc/client.ts";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fireEvent, screen, waitFor, within } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import {
  caretIn,
  openMenu,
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
  docOf,
  heading,
  line,
  pageIds,
  samplePage,
  synced,
  type Block,
} from "./page-samples.ts";
import { pagesQuery } from "./pages-query.ts";

// Synced blocks: the same blocks in several Pages. That a change reaches the others is the
// server's doing (apps/server/src/pages/synced-blocks.test.ts).

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage(pageIds.plan, "Beds for next year", 50);
const id = "5b000000-0000-4000-8000-000000000001";
const others = ["Garden", "What the shed holds"].map((title, index) =>
  samplePage(`5b000000-0000-4000-8000-0000000000a${index}`, title, 60 + index),
);

const rules = synced(
  id,
  heading(2, "Watering"),
  line("Early, before the sun is on the beds."),
  bullets(["Beans twice a week"], ["Peas once"]),
);

/** A Page with this text, whose synced block stands in two others as well. */
function inThree(...blocks: Block[]) {
  const story = writingOn(page, docOf(heading(1, "Beds"), ...blocks));
  return {
    ...story,
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      const undo = story.beforeEach({ loaded });
      seeded((queryClient: QueryClient) => {
        queryClient.setQueryData(pagesQuery.queryKey, (all = []) => [...all, ...others]);
        queryClient.setQueryData(
          orpc.page.withSynced.queryOptions({ input: { id } }).queryKey,
          [page, ...others].map((each) => each.id),
        );
        return () => {};
      })({ loaded });
      return undo;
    },
  };
}

const says = (loaded: Loaded, ...expected: string[]) =>
  waitFor(() => expect(outline(serverOf(loaded, page.id).doc)).toBe(expected.join("\n")));
const blockWith = async (canvas: Canvas, words: string) =>
  (await within(await textOf(canvas)).findByText(words)).closest<HTMLElement>(".synced")!;
const whereButton = (block: HTMLElement, name: string) =>
  within(block).getByRole("button", { name });

/** With the caret in it, a line shows what belongs to it, and in how many Pages it stands. */
export const InThreePages = meta.story({
  ...inThree(line("What goes for all of them:"), rules, line("The rest is as last year.")),
  play: async ({ canvas }) => {
    const block = await blockWith(canvas, "Early, before the sun is on the beds.");
    const button = whereButton(block, "In 3 Pages");
    await expect(button).not.toBeVisible();
    caretIn(within(block).getByText("Early, before the sun is on the beds."), 5);
    await waitFor(() => expect(button).toBeVisible());
  },
});

/** The button leads to the other Pages. */
export const WhereItStands = meta.story({
  ...inThree(line("What goes for all of them:"), rules, line("The rest is as last year.")),
  play: async ({ canvas, userEvent }) => {
    const block = await blockWith(canvas, "Early, before the sun is on the beds.");
    caretIn(within(block).getByText("Early, before the sun is on the beds."), 5);
    await waitFor(() => expect(whereButton(block, "In 3 Pages")).toBeVisible());
    await userEvent.click(whereButton(block, "In 3 Pages"));
    const menu = within(await screen.findByRole("menu"));
    const items = menu.getAllByRole("menuitem").map((each) => each.textContent);
    await expect(items).toEqual([
      "Garden",
      "What the shed holds",
      "Copy synced block",
      "Stop syncing here",
    ]);
    await expect(menu.getByRole("menuitem", { name: "Garden" })).toHaveAttribute(
      "href",
      expect.stringContaining(others[0]!.id),
    );
  },
});

/** Blocks become one from their menu, and it is on the clipboard for the other Page. */
export const MadeOfABlock = meta.story({
  ...writingOn(page, docOf(line("Water early."), line("Below"))),
  play: async ({ canvas, loaded, userEvent }) => {
    const copied: ClipboardItem[] = [];
    const { clipboard } = navigator;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { write: async (items: ClipboardItem[]) => void copied.push(...items) },
    });
    try {
      await openMenu(canvas, "Water early.");
      await userEvent.click(screen.getByRole("menuitem", { name: "Sync with another Page" }));
      await screen.findByText("Copied. Paste it in another Page, and both always say the same.");
    } finally {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: clipboard });
    }
    const made = serverOf(loaded, page.id);
    await waitFor(() => expect(made.doc.firstChild!.type.name).toBe("synced"));
    const html = await (await copied[0]!.getType("text/html")).text();
    await expect(html).toContain(`data-synced="${made.doc.firstChild!.attrs["id"]}"`);
    await expect(
      whereButton(await blockWith(canvas, "Water early."), "Only here so far"),
    ).toBeInTheDocument();
    // Pasted, it is the same block, and says the same from the first letter on.
    caretIn(await within(await textOf(canvas)).findByText("Below"), 5);
    await userEvent.keyboard("{Enter}");
    await paste(canvas, { "text/html": html, "text/plain": "Water early." });
    await waitFor(() =>
      expect(made.doc.children.filter(({ type }) => type.name === "synced")).toHaveLength(2),
    );
    const [first] = within(await textOf(canvas)).getAllByText("Water early.");
    caretIn(first!, 12);
    await userEvent.keyboard(" Or late.");
    await waitFor(() =>
      expect(
        within(canvas.getByRole("textbox", { name: "Text" })).getAllByText("Water early. Or late."),
      ).toHaveLength(2),
    );
    // One step of Undo takes it back in both.
    await userEvent.keyboard("{Control>}z{/Control}");
    await waitFor(() =>
      expect(
        within(canvas.getByRole("textbox", { name: "Text" })).getAllByText("Water early."),
      ).toHaveLength(2),
    );
  },
});

/** Words copied out of one are only words, wherever they are pasted. */
export const APieceOfOne = meta.story({
  ...inThree(synced(id, line("Beans"), line("Peas")), line("Below")),
  play: async ({ canvas, loaded }) => {
    const text = await textOf(canvas);
    caretIn(await within(text).findByText("Beans"), 2);
    document.getSelection()!.extend(within(text).getByText("Peas").firstChild!, 2);
    const clipboardData = new DataTransfer();
    await waitFor(async () => {
      text.dispatchEvent(
        new ClipboardEvent("copy", { clipboardData, bubbles: true, cancelable: true }),
      );
      await expect(clipboardData.getData("text/plain")).toBe("ans\n\nPe");
    });
    await expect(clipboardData.getData("text/html")).not.toContain("data-synced");
    caretIn(within(text).getByText("Below"), 5);
    await paste(canvas, clipboardData);
    await says(loaded, "# Beds", "Beans", "  Peas", "Belowans", "Pe");
  },
});

/** Its blocks stay here as they are, and are the Page's own again. */
export const NoLongerSynced = meta.story({
  ...inThree(rules, line("Below")),
  play: async ({ canvas, loaded, userEvent }) => {
    await openMenu(canvas, "Early, before the sun is on the beds.");
    await userEvent.click(screen.getByRole("menuitem", { name: "Stop syncing here" }));
    await says(
      loaded,
      "# Beds",
      "## Watering",
      "Early, before the sun is on the beds.",
      "- Beans twice a week",
      "- Peas once",
      "Below",
    );
  },
});

/** "/" makes an empty one, and Enter in its empty last line goes on below it. */
export const WrittenFromTheKeyboard = meta.story({
  ...writingOn(page, docOf(line("Above"), line(""))),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    text.focus();
    document.getSelection()!.collapse(text.lastElementChild, 0);
    await userEvent.keyboard("/synced");
    await screen.findByRole("option", { name: "Synced block" });
    await userEvent.keyboard("{Enter}Beans{Enter}Peas{Enter}{Enter}After");
    await says(loaded, "Above", "Beans", "  Peas", "After");
    const block = serverOf(loaded, page.id).doc.child(1);
    await expect(block.type.name).toBe("synced");
    // Backspace at its start takes no words out of the other Pages.
    caretIn(within(text).getByText("Beans"), 0);
    await userEvent.keyboard("{Backspace}");
    await says(loaded, "Above", "Beans", "  Peas", "After");
  },
});

/** On a phone the button is there with the caret, and the block's panel has the same. */
export const OnAPhone = meta.story({
  ...inThree(line("What goes for all of them:"), rules, line("The rest is as last year.")),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas, userEvent }) => {
    const block = await blockWith(canvas, "Early, before the sun is on the beds.");
    caretIn(within(block).getByText("Early, before the sun is on the beds."), 5);
    await waitFor(() => expect(whereButton(block, "In 3 Pages")).toBeVisible());
    await userEvent.click(await canvas.findByRole("button", { name: "This block" }));
    const panel = within(await canvas.findByRole("group", { name: "This block" }));
    await expect(panel.getByRole("button", { name: "Copy synced block" })).toBeInTheDocument();
    await expect(panel.getByRole("button", { name: "Stop syncing here" })).toBeInTheDocument();
  },
});

/** In German. */
export const InGerman = meta.story({
  ...inThree(rules),
  globals: { language: "de-DE" },
  play: async ({ canvas }) => {
    const words = await canvas.findByText("Early, before the sun is on the beds.");
    caretIn(words, 5);
    const block = words.closest<HTMLElement>(".synced")!;
    await waitFor(() => expect(whereButton(block, "In 3 Seiten")).toBeVisible());
    await fireEvent.pointerMove(words);
  },
});
