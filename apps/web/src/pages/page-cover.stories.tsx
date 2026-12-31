import type { Page, PageCover } from "@loom/contract";
import { expect, fireEvent, screen, waitFor, within } from "storybook/test";
import { textOf, writingOn, type Canvas, type Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import {
  gardenPhoto,
  halfSent,
  sampleId,
  type SampleAttachmentServer,
} from "../attachments/attachment-samples.ts";
import { checklist, docOf, heading, line, pageIds, samplePage } from "./page-samples.ts";

// The cover across a Page's top: how it stands in every state, and how the person picks,
// moves and removes one.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const phone = { viewport: { value: "phone" } };
const text = docOf(
  line("What the garden needs before the frost."),
  heading(1, "Beds"),
  line("Beans go along the south fence, corn behind them."),
  checklist(["Mend the gate", true], ["Order seeds", false]),
);
const photo: PageCover = {
  of: { type: "picture", id: sampleId(1), name: "garden.jpg" },
  height: "medium",
  at: 60,
};
const fog: PageCover = {
  of: { type: "gradient", colours: ["#e4eaef", "#aebdca"], angle: 135 },
  height: "medium",
  at: 50,
};
const plain = samplePage(pageIds.plan, "Beds for next year", 50, { icon: "🌱" });

function pageWith(
  cover?: PageCover,
  more: Partial<Page> = {},
  before: (server: SampleAttachmentServer) => void = () => {},
) {
  const page = { ...plain, ...(cover ? { style: { cover } } : {}), ...more };
  const story = writingOn(page, text);
  return {
    ...story,
    beforeEach: (context: { loaded: Loaded }) => {
      before(context.loaded.attachments as SampleAttachmentServer);
      return story.beforeEach(context);
    },
  };
}

/** Also under the open panel, which hides the Page from a screen reader. */
const coverIn = (canvas: Canvas) => canvas.findByRole("img", { name: "Cover", hidden: true });
const button = (name: string) => screen.findByRole("button", { name });
/** Opens the panel that a cover is picked in. */
async function openPanel(
  canvas: Canvas,
  userEvent: { click: (element: Element) => Promise<void> },
  by: "Add cover" | "Change cover",
) {
  await textOf(canvas);
  await userEvent.click(await canvas.findByRole("button", { name: by }));
  return within(await screen.findByRole("dialog", { name: "Cover" }));
}

/** A picture, cut to a strip, with the icon on its lower edge. */
export const Picture = meta.story({
  ...pageWith(photo),
  play: async ({ canvas }) => {
    const cover = (await coverIn(canvas)) as HTMLImageElement;
    await waitFor(() => expect(cover.naturalWidth).toBeGreaterThan(0));
    await expect(cover).toHaveStyle({ objectPosition: "50% 60%" });
    const icon = await canvas.findByRole("button", { name: "Change the icon" });
    await expect(icon.getBoundingClientRect().top).toBeLessThan(
      cover.getBoundingClientRect().bottom,
    );
  },
});

/** Colors that run into each other. */
export const Gradient = meta.story({
  ...pageWith(fog),
  play: async ({ canvas }) => {
    await expect(await coverIn(canvas)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Reposition" })).toBeNull();
  },
});

/** Without an icon its plain sign stands below the cover. */
export const WithoutAnIcon = meta.story({
  ...pageWith({ ...photo, height: "low" }, { icon: null }),
  play: async ({ canvas }) => {
    const cover = await coverIn(canvas);
    const icon = await canvas.findByRole("button", { name: "Change the icon" });
    await expect(icon.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      cover.getBoundingClientRect().bottom,
    );
  },
});

/** On a phone it is lower, and what changes it always shows. */
export const OnAPhone = meta.story({
  ...pageWith(photo),
  globals: phone,
  play: async ({ canvas }) => {
    await coverIn(canvas);
    await expect(await canvas.findByRole("button", { name: "Change cover" })).toBeVisible();
  },
});

/** The first cover: "Add cover" shows beside the icon, and a gradient is there at a press. */
export const Adding = meta.story({
  ...pageWith(),
  play: async ({ canvas, userEvent }) => {
    const panel = await openPanel(canvas, userEvent, "Add cover");
    await expect(panel.queryByRole("button", { name: "Remove cover" })).toBeNull();
    await userEvent.click(panel.getByRole("button", { name: "Dawn" }));
    await coverIn(canvas);
    await expect(await button("Dawn")).toHaveAttribute("aria-pressed", "true");
    await expect(canvas.queryByRole("button", { name: "Add cover", hidden: true })).toBeNull();
    // It stays open, to try another one and to say how high it stands.
    await expect(await button("Medium")).toHaveAttribute("aria-pressed", "true");
  },
});

/** Its height, the part that shows, and the way back to none. */
export const Changing = meta.story({
  ...pageWith(photo),
  play: async ({ canvas, userEvent }) => {
    const panel = await openPanel(canvas, userEvent, "Change cover");
    const cover = await coverIn(canvas);
    const before = cover.getBoundingClientRect().height;
    await userEvent.click(panel.getByRole("button", { name: "High" }));
    await waitFor(() => expect(cover.getBoundingClientRect().height).toBeGreaterThan(before));
    await userEvent.click(panel.getByRole("button", { name: "Top" }));
    await waitFor(() => expect(cover).toHaveStyle({ objectPosition: "50% 0%" }));
  },
});

export const Removed = meta.story({
  ...pageWith(fog),
  play: async ({ canvas, userEvent }) => {
    const panel = await openPanel(canvas, userEvent, "Change cover");
    await userEvent.click(panel.getByRole("button", { name: "Remove cover" }));
    await waitFor(() => expect(canvas.queryByRole("img", { name: "Cover" })).toBeNull());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(canvas.getByRole("button", { name: "Add cover" })).toHaveFocus());
  },
});

/** The panel on a phone, in German. */
export const PanelOnAPhone = meta.story({
  ...pageWith(photo),
  globals: { ...phone, language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Titelbild ändern" }));
    await screen.findByRole("dialog", { name: "Titelbild" });
  },
});

/** A picture of this device is there at once and sent meanwhile. */
export const OwnPicture = meta.story({
  ...pageWith(),
  play: async ({ canvas, loaded, userEvent }) => {
    await openPanel(canvas, userEvent, "Add cover");
    const input = document.querySelector<HTMLInputElement>("[data-cover-file]")!;
    await userEvent.upload(input, await gardenPhoto("fence.svg"));
    const cover = (await coverIn(canvas)) as HTMLImageElement;
    await waitFor(() => expect(cover.naturalWidth).toBeGreaterThan(0));
    const { arrived } = loaded.attachments as SampleAttachmentServer;
    await waitFor(() => expect(arrived.size).toBe(1));
  },
});

/** What is no picture stays out, and says why. */
export const NoPicture = meta.story({
  ...pageWith(),
  play: async ({ canvas, userEvent }) => {
    await openPanel(canvas, userEvent, "Add cover");
    const input = document.querySelector<HTMLInputElement>("[data-cover-file]")!;
    fireEvent.change(input, { target: { files: [new File(["beans"], "beans.txt")] } });
    await screen.findByText("beans.txt isn't a picture.");
    await expect(canvas.queryByRole("img", { name: "Cover" })).toBeNull();
  },
});

/** "Reposition": the picture is dragged, or moved with the arrows, until the right part shows. */
export const Repositioning = meta.story({
  ...pageWith(photo),
  play: async ({ canvas, userEvent }) => {
    const cover = await coverIn(canvas);
    await userEvent.click(await canvas.findByRole("button", { name: "Reposition" }));
    const area = await canvas.findByRole("slider", { name: "Shows" });
    await expect(area).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    await expect(cover).toHaveStyle({ objectPosition: "50% 50%" });
    // Down with the pointer brings more of its top.
    await userEvent.pointer([
      { keys: "[MouseLeft>]", target: area, coords: { x: 300, y: 100 } },
      { target: area, coords: { x: 300, y: 140 } },
      { keys: "[/MouseLeft]", target: area, coords: { x: 300, y: 140 } },
    ]);
    await expect(Number(area.getAttribute("aria-valuenow"))).toBeLessThan(50);
  },
});

/** Kept, it is where it was dragged to; with Esc it is as before. */
export const Repositioned = meta.story({
  ...pageWith(photo),
  play: async ({ canvas, userEvent }) => {
    const cover = await coverIn(canvas);
    const reposition = () => canvas.findByRole("button", { name: "Reposition" });
    await userEvent.click(await reposition());
    await userEvent.keyboard("{Home}{Escape}");
    await expect(cover).toHaveStyle({ objectPosition: "50% 60%" });
    await waitFor(async () => expect(await reposition()).toHaveFocus());
    await userEvent.click(await reposition());
    await userEvent.keyboard("{Home}");
    await userEvent.click(await canvas.findByRole("button", { name: "Save position" }));
    await expect(cover).toHaveStyle({ objectPosition: "50% 0%" });
  },
});

/** On its way from this device. */
export const Sending = meta.story({
  ...pageWith(photo, {}, () => halfSent(1, 0.4)),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("progressbar")).toBeInTheDocument();
  },
});

/** Loom took it not: why, and the way to send it all the same. */
export const NotSent = meta.story({
  ...pageWith(photo, {}, () => halfSent(1, 0.4, { trouble: "refused" })),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: /Try again/ })).toBeVisible();
  },
});

/** Neither Loom nor a backup has the picture. */
export const Missing = meta.story({
  ...pageWith(photo, {}, (server) => server.stands.set(sampleId(1), "missing")),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/garden\.jpg/)).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Change cover" })).toBeInTheDocument();
  },
});
