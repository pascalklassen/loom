import type { QueryClient } from "@tanstack/react-query";
import { expect, fireEvent, fn, screen, waitFor, within } from "storybook/test";
import { cornerMore } from "../../.storybook/app-at.ts";
import { wroteToClipboard } from "../../.storybook/link-story.ts";
import { caretIn, type Loaded, serverOf, textOf, writingOn } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { orpc } from "../rpc/client.ts";
import { docOf, heading, line, samplePage } from "./page-samples.ts";

// "Copy as Markdown", in a Page's "…" and in the menu of its row in the sidebar. What the
// server writes is in apps/server/src/export/export-wire.test.ts.

const page = samplePage("9e000000-0000-4000-8000-000000000001", "Beds for next year", 50);
const onThePage = writingOn(
  page,
  docOf(heading(1, "North bed"), line("Peas along the fence, so that they climb.")),
);
const markdown =
  "# Beds for next year\n\n## North bed\n\nPeas along the fence, so that they climb.\n";
const answer = fn(async (_asked: unknown) => ({ markdown }));

const meta = preview.meta({
  parameters: {
    layout: "fullscreen",
    // Radix hides the page behind an open menu from screen readers and keeps the focus in the menu.
    a11y: { config: { rules: [{ id: "aria-hidden-focus", enabled: false }] } },
  },
});
const copying = {
  ...onThePage,
  parameters: { ...onThePage.parameters, ...meta.input.parameters },
  beforeEach: [
    onThePage.beforeEach,
    ({ loaded }: { loaded: Loaded }) => {
      answer.mockClear();
      (loaded.queryClient as QueryClient).setMutationDefaults(orpc.page.markdown.mutationKey(), {
        mutationFn: answer,
      });
    },
  ],
};
const item = (name = "Copy as Markdown") => screen.findByRole("menuitem", { name });
const told = (words: string) => waitFor(() => expect(screen.getByText(words)).toBeVisible());

/** In the Page's "…": what the server wrote is on the clipboard, and then the toast says so. */
export const FromItsMenu = meta.story({
  ...copying,
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    const wrote = await wroteToClipboard(async () => {
      await userEvent.click(await cornerMore(canvas));
      await userEvent.click(await item());
      await told("Page copied as Markdown");
    });
    await expect(wrote).toBe(markdown);
    // Its links lead to Loom where this window has it.
    await expect(answer.mock.calls[0]![0]).toEqual({
      pageId: page.id,
      origin: window.location.origin,
    });
  },
});

/** The same on its row in the sidebar, right under "Copy link". */
export const FromItsRow = meta.story({
  ...copying,
  play: async ({ canvas, userEvent }) => {
    const nav = within(await canvas.findByRole("navigation", { name: "Sidebar" }));
    const row = await nav.findByRole("link", { name: page.title });
    const { left, bottom } = row.getBoundingClientRect();
    const wrote = await wroteToClipboard(async () => {
      fireEvent.contextMenu(row, { clientX: left + 24, clientY: bottom - 8 });
      await item();
      const names = screen.getAllByRole("menuitem").map(({ textContent }) => textContent);
      await expect(names[names.indexOf("Copy link") + 1]).toBe("Copy as Markdown");
      await userEvent.click(await item());
      await told("Page copied as Markdown");
    });
    await expect(wrote).toBe(markdown);
  },
});

/** What was typed last is with the server before that writes the Page down. */
export const WithWhatWasJustTyped = meta.story({
  ...copying,
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    answer.mockImplementationOnce(async () => ({ markdown: serverOf(loaded, page.id).text }));
    const last = within(text).getByText(/climb\.$/);
    caretIn(last, last.textContent.length);
    await userEvent.keyboard(" Beans too.");
    const wrote = await wroteToClipboard(async () => {
      await userEvent.click(await cornerMore(canvas));
      await userEvent.click(await item());
      await told("Page copied as Markdown");
    });
    await expect(wrote).toContain("so that they climb. Beans too.");
  },
});

/** The server can't: nothing is copied, and the toast says why. */
export const Failed = meta.story({
  ...copying,
  globals: { language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    answer.mockImplementationOnce(async () => {
      throw new TypeError("Failed to fetch");
    });
    const [topBar] = canvas.getAllByRole("banner");
    await userEvent.click(within(topBar!).getByRole("button", { name: /^Mehr für/ }));
    await userEvent.click(await item("Als Markdown kopieren"));
    await waitFor(() =>
      expect(
        screen.getByText(/^Die Seite konnte nicht kopiert werden: .*nicht erreichbar/),
      ).toBeVisible(),
    );
  },
});
