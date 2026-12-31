import type { Page } from "@loom/contract";
import type { PageDoc } from "@loom/pages";
import type { QueryClient } from "@tanstack/react-query";
import { expect, screen, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import { caretAfter, paste, wroteToClipboard } from "../../.storybook/link-story.ts";
import {
  caretIn,
  openMenu,
  serverOf,
  textOf,
  titleOf,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { seedSidebar } from "../../.storybook/sidebar-data.ts";
import {
  bullets,
  docOf,
  heading,
  line,
  lineWith,
  pageIds,
  samplePage,
  SamplePageServer,
  type Block,
  type SamplePageServers,
} from "./page-samples.ts";
import { pagesQuery } from "./pages-query.ts";

// Links to one block of a Page: its menu copies them, they say what it says now, and lead to it.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const phone = { viewport: { value: "phone" } };
const mix = "9b000000-0000-4000-8000-000000000001";
const lid = "9b000000-0000-4000-8000-000000000002";
const plan = samplePage(pageIds.plan, "Beds for next year", 50);
const compost: Page = {
  ...samplePage("9a000000-0000-4000-8000-0000000000bb", "Compost", 90, { icon: "🪱" }),
  parts: [
    { id: mix, words: "The right mix" },
    { id: lid, words: "The old lid leaks", gone: true },
  ],
};
const weeks = Array.from({ length: 24 }, (_, week) =>
  line(`Week ${week + 1}: turn it over, and see that it is as damp as a wrung-out cloth.`),
);
const compostText = docOf(
  heading(1, "Every week"),
  ...weeks,
  heading(2, "The right mix"),
  bullets(["Two parts brown"], ["One part green"]),
  ...weeks,
);
const linkTo = (part: string): Block => ({ type: "pageLink", attrs: { id: compost.id, part } });
const linking = docOf(
  lineWith("Before the beds, see ", linkTo(mix), "."),
  lineWith("Mend this first: ", linkTo(lid)),
  line("Sow the peas"),
);

/** The story at one of two Pages, the plan with this text. */
function at(address: string, text: PageDoc = linking) {
  return {
    ...appAt(address),
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      const servers = loaded.pageServers as SamplePageServers;
      servers.put(plan.id, new SamplePageServer(plan.title, text));
      servers.put(compost.id, new SamplePageServer(compost.title, compostText));
      return seeded((queryClient: QueryClient) => {
        const undo = seedSidebar(queryClient);
        queryClient.setQueryData(pagesQuery.queryKey, [plan, compost]);
        return undo;
      })({ loaded });
    },
  };
}

/** What the last line of the plan is made of, as the server has it. */
const lastLine = (loaded: Loaded) =>
  serverOf(loaded, plan.id).doc.lastChild!.children.map(({ text, attrs }) => text ?? attrs);

/** The block is in sight, tinted for a moment. */
async function isLedTo(canvas: Canvas): Promise<void> {
  const led = await canvas.findByRole("heading", { name: "The right mix" });
  await waitFor(() => expect(led).toHaveAttribute("data-led-to"));
  await waitFor(() => expect(led.getBoundingClientRect().top).toBeLessThan(200));
  await expect(led.getBoundingClientRect().top).toBeGreaterThan(0);
}

/** It says its Page's title and what the block says now, and a click leads to the block. */
export const ALinkToABlock = meta.story({
  ...at(`/pages/${plan.id}`),
  play: async ({ canvas, userEvent }) => {
    const text = within(await textOf(canvas));
    const link = await text.findByRole("link", { name: "Compost › The right mix" });
    await userEvent.click(link);
    await waitFor(async () => expect(await titleOf(canvas)).toHaveValue("Compost"));
    await isLedTo(canvas);
    await expect(document.getSelection()!.focusNode!.textContent).toBe("The right mix");
  },
});

/** On a phone the keyboard stays away. */
export const ALinkToABlockOnAPhone = meta.story({
  ...at(`/pages/${plan.id}`),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("link", { name: "Compost › The right mix" }));
    await isLedTo(canvas);
  },
});

/** A block that was deleted: its links say so, and lead to its Page. */
export const ALinkToADeletedBlock = meta.story({
  ...at(`/pages/${plan.id}`),
  play: async ({ canvas, userEvent }) => {
    const text = within(await textOf(canvas));
    const link = await text.findByRole("link", { name: "Compost › The old lid leaks" });
    await expect(link.parentElement).toHaveTextContent(/deleted$/);
    await userEvent.click(link);
    await waitFor(async () => expect(await titleOf(canvas)).toHaveValue("Compost"));
    await screen.findByText("The block this link led to isn't there anymore.");
  },
});

/** "Copy link" in the menu of a block. Pasted into a Page, the address is such a link. */
export const CopyingALinkToABlock = meta.story({
  ...at(`/pages/${plan.id}`, docOf(heading(1, "What to sow first"), line("Peas, see "))),
  play: async ({ canvas, loaded, userEvent }) => {
    const wrote = await wroteToClipboard(async () => {
      await openMenu(canvas, "What to sow first");
      await userEvent.click(await screen.findByRole("menuitem", { name: "Copy link" }));
      await screen.findByText("Link copied");
    });
    const [, part] = /\/pages\/[^#]+#(.+)$/.exec(wrote)!;
    await caretAfter(canvas, "Peas, see ");
    await paste(canvas, { "text/plain": wrote });
    await waitFor(() => expect(lastLine(loaded)).toEqual(["Peas, see ", { id: plan.id, part }]));
    const text = within(await textOf(canvas));
    await text.findByRole("link", { name: "Beds for next year › What to sow first" });
  },
});

/** Where it stands in that menu. */
export const InTheMenuOfABlock = meta.story({
  ...at(`/pages/${plan.id}`, docOf(heading(1, "What to sow first"), line("Peas"))),
  play: async ({ canvas }) => {
    await openMenu(canvas, "What to sow first");
    await expect(await screen.findByRole("menuitem", { name: "Copy link" })).toBeVisible();
  },
});

/** On a phone it is among what can be done to the block. */
export const CopyingALinkToABlockOnAPhone = meta.story({
  ...at(`/pages/${plan.id}`),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    caretIn(await within(await textOf(canvas)).findByText("Sow the peas"), 1);
    await userEvent.click(await canvas.findByRole("button", { name: "This block" }));
    const wrote = await wroteToClipboard(async () => {
      await userEvent.click(await canvas.findByRole("button", { name: "Copy link" }));
      await screen.findByText("Link copied");
    });
    await expect(wrote).toContain(`/pages/${plan.id}#`);
  },
});
