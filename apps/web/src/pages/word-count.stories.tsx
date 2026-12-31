import { expect, screen, waitFor, within } from "storybook/test";
import { caretIn, textOf, writingOn, type Canvas } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { docOf, heading, line, longText, pageIds, samplePage } from "./page-samples.ts";

// How much a Page says, under all else in its "…".

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage(pageIds.plan, "Beds for next year", 50, { icon: "🌱" });
const first = "Beans go along the south fence.";
const text = docOf(
  line(first),
  heading(1, "Before the frost"),
  line("Mend the gate – and oil it."),
);

type Hand = { click: (element: Element) => Promise<void> };
/** The Page's own "…": its row in the sidebar has one of that name too. */
async function openMenu(canvas: Canvas, userEvent: Hand): Promise<HTMLElement> {
  const bar = within(canvas.getByRole("banner"));
  await userEvent.click(bar.getByRole("button", { name: "More for Beds for next year" }));
  return screen.findByRole("menu");
}

/** Its last line, for the text alone: the title counts as little as a dash does. */
export const Counted = meta.story({
  ...writingOn(page, text),
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    const menu = await openMenu(canvas, userEvent);
    await expect(menu.lastElementChild).toHaveTextContent(/^15 words, 74 characters$/);
  },
});

/** Selected words are counted by themselves as well. */
export const SelectedWords = meta.story({
  ...writingOn(page, text),
  play: async ({ canvas, userEvent }) => {
    const words = within(await textOf(canvas)).getByText(first);
    caretIn(words, 0);
    document.getSelection()!.extend(words.firstChild!, "Beans go along".length);
    await screen.findByRole("toolbar");
    const menu = await openMenu(canvas, userEvent);
    await expect(within(menu).getByText("Selected: 3 words, 14 characters")).toBeVisible();
  },
});

/** So are marked blocks. */
export const MarkedBlocks = meta.story({
  ...writingOn(page, text),
  play: async ({ canvas, userEvent }) => {
    const words = await textOf(canvas);
    caretIn(within(words).getByText(first), 0);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(words.querySelector("[data-marked]")).not.toBeNull());
    const menu = await openMenu(canvas, userEvent);
    await expect(within(menu).getByText("Selected: 6 words, 31 characters")).toBeVisible();
  },
});

/** A long one, on a phone. */
export const ManyOnAPhone = meta.story({
  ...writingOn(page, longText),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    const menu = await openMenu(canvas, userEvent);
    const count = within(menu).getByText("528 words, 2.655 characters");
    count.scrollIntoView();
    await expect(count).toBeVisible();
  },
});

/** The same in German. */
export const InGerman = meta.story({
  ...writingOn(page, longText),
  globals: { language: "de-DE", viewport: { value: "phone" } },
  play: async ({ canvas, userEvent }) => {
    await canvas.findByRole("textbox", { name: "Text" });
    const bar = within(canvas.getByRole("banner"));
    await userEvent.click(bar.getByRole("button", { name: "Mehr für Beds for next year" }));
    const count = await screen.findByText("528 Wörter, 2.655 Zeichen");
    count.scrollIntoView();
    await expect(count).toBeVisible();
  },
});

/** Where nothing is written there is nothing to say. */
export const NothingWritten = meta.story({
  ...writingOn(page),
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    const menu = await openMenu(canvas, userEvent);
    await expect(within(menu).queryByText(/word/)).toBeNull();
  },
});
