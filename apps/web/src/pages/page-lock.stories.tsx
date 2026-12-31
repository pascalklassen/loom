import type { Page, PageCover } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, screen, waitFor, within } from "storybook/test";
import {
  serverOf,
  textOf,
  titleOf,
  writingOn,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { sampleId } from "../attachments/attachment-samples.ts";
import { checklist, docOf, heading, line, pageIds, samplePage } from "./page-samples.ts";
import { pagesQuery } from "./pages-query.ts";

// A locked Page: nothing in it is changed, a sign in the top bar says so and unlocks it, and its
// "…" locks and unlocks it. What a View and a button for new rows do there is in
// view-in-page.stories.tsx and new-row-block.stories.tsx.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const phone = { viewport: { value: "phone" } };
const open = samplePage(pageIds.plan, "House rules", 50, { icon: "🏡" });
const locked: Page = { ...open, locked: true };
const cover: PageCover = {
  of: { type: "picture", id: sampleId(1), name: "garden.jpg" },
  height: "medium",
  at: 60,
};
const text = docOf(
  line("What we agreed on, so that nobody has to ask again."),
  heading(1, "Every evening"),
  checklist(["Lock the back door", true], ["Take the key off the hook", false]),
);

/** In the top bar: the sidebar's rows have a "…" of that name too. */
const inBar = (canvas: Canvas) => within(canvas.getByRole("banner"));
const sign = (canvas: Canvas) =>
  inBar(canvas).findByRole("button", { name: "Locked: unlock this Page" });
const isLocked = (loaded: Loaded) =>
  (loaded.queryClient as QueryClient)
    .getQueryData<Page[]>(pagesQuery.queryKey)!
    .find(({ id }) => id === open.id)!.locked;

/** It reads as ever, and nothing that would change it is offered. */
export const Locked = meta.story({
  ...writingOn(locked, text),
  play: async ({ canvas, loaded, userEvent }) => {
    const words = await textOf(canvas);
    await expect(await sign(canvas)).toBeVisible();
    await expect(await titleOf(canvas)).toHaveAttribute("readonly");
    await expect(words).toHaveAttribute("contenteditable", "false");
    await expect(canvas.queryByRole("button", { name: "Change the icon" })).toBeNull();
    await expect(canvas.queryByRole("button", { name: "Add cover" })).toBeNull();
    // A box stays as it is ticked.
    const box = within(words).getByRole("checkbox", { name: "Take the key off the hook" });
    await userEvent.click(box);
    await expect(box).not.toBeChecked();
    await userEvent.click(within(words).getByText(/^What we agreed on/));
    await userEvent.keyboard("Not this");
    await expect(serverOf(loaded, open.id).text).not.toContain("Not this");
  },
});

/** Its cover stays too: only what it shows is left of it. */
export const LockedWithACover = meta.story({
  ...writingOn({ ...locked, style: { cover } }, text),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("img", { name: "Cover" })).toBeVisible();
    await expect(await sign(canvas)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Change cover" })).toBeNull();
  },
});

/** On a phone the sign has room beside the buttons there. */
export const LockedOnAPhone = meta.story({
  ...writingOn(locked, text),
  globals: phone,
  play: async ({ canvas }) => {
    await textOf(canvas);
    await expect(await sign(canvas)).toBeVisible();
    const main = canvas.getByRole("main");
    await expect(main.scrollWidth).toBe(main.clientWidth);
  },
});

/** "Lock" in its "…" locks it at once. A press on the sign unlocks it, and a line offers it back. */
export const LockedAndUnlocked = meta.story({
  ...writingOn(open, text),
  play: async ({ canvas, loaded, userEvent }) => {
    const words = await textOf(canvas);
    const more = inBar(canvas).getByRole("button", { name: "More for House rules" });
    await userEvent.click(more);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Lock" }));
    await waitFor(() => expect(words).toHaveAttribute("contenteditable", "false"));
    await expect(isLocked(loaded)).toBe(true);

    await userEvent.click(more);
    await expect(await screen.findByRole("menuitem", { name: "Unlock" })).toBeVisible();
    await expect(screen.getByRole("menuitem", { name: /^Style/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());

    await userEvent.click(await sign(canvas));
    await waitFor(() => expect(words).toHaveAttribute("contenteditable", "true"));
    await expect(isLocked(loaded)).toBeUndefined();
    await userEvent.click(await screen.findByRole("button", { name: "Lock again" }));
    await expect(await sign(canvas)).toBeVisible();
  },
});
