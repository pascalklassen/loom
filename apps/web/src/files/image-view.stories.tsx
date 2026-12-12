import { expect, userEvent, waitFor } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { sampleImage } from "./image-samples.ts";
import { ImageView } from "./image-view.tsx";

// An image tab's view (docs/decisions/ui-and-editor.md, Image tabs): fitted to
// the tab, at its actual size, zoomed in and out by the header or the keys.
// The sample is 800 × 500, larger than the tab here.

const meta = preview.meta({
  component: ImageView,
  tags: ["ai-generated"],
  args: { src: sampleImage, path: "assets/logo.png" },
  render: (args) => (
    <div className="h-[360px] w-[640px] overflow-hidden rounded-lg border">
      <ImageView {...args} />
    </div>
  ),
});

const slow = { timeout: 5000 };

/** The image once it has loaded. */
async function loadedImage(canvasElement: HTMLElement): Promise<HTMLImageElement> {
  return waitFor(() => {
    const viewport = canvasElement.querySelector('[role="group"][aria-busy="false"]');
    const image = viewport?.querySelector("img");
    if (!image) throw new Error("Not loaded yet");
    return image;
  }, slow);
}

/** The zoom the header shows, as a number of percent. */
function percentShown(canvasElement: HTMLElement): number {
  return Number.parseInt(canvasElement.querySelector("output")?.textContent ?? "", 10);
}

/** It opens fitted to the tab: smaller than its actual size, whole. */
export const Fitted = meta.story({
  play: async ({ canvas, canvasElement }) => {
    const image = await loadedImage(canvasElement);
    await expect(canvas.getByRole("button", { name: "Fit" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(canvas.getByRole("button", { name: "Actual size" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect(canvas.getByText("800 × 500")).toBeVisible();
    await expect(percentShown(canvasElement)).toBeLessThan(100);
    await expect(image.getBoundingClientRect().height).toBeLessThan(300);
  },
});

/** Actual size shows it pixel for pixel, larger than the tab; the tab scrolls. */
export const ActualSize = meta.story({
  play: async ({ canvas, canvasElement }) => {
    const image = await loadedImage(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Actual size" }));
    await expect(canvas.getByRole("button", { name: "Actual size" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(canvas.getByRole("button", { name: "Fit" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await waitFor(() => expect(percentShown(canvasElement)).toBe(100));
    await expect(image.getBoundingClientRect().width).toBe(800);
  },
});

/** Zoom in and out from the header's buttons, a step at a time. */
export const Zooming = meta.story({
  play: async ({ canvas, canvasElement }) => {
    await loadedImage(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Actual size" }));
    await userEvent.click(canvas.getByRole("button", { name: "Zoom in" }));
    await waitFor(() => expect(percentShown(canvasElement)).toBe(125));
    await userEvent.click(canvas.getByRole("button", { name: "Zoom out" }));
    await userEvent.click(canvas.getByRole("button", { name: "Zoom out" }));
    await waitFor(() => expect(percentShown(canvasElement)).toBe(75));
    await expect(canvas.getByRole("button", { name: "Fit" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  },
});

/**
 * Every control is reached with Tab, then the image itself: there + and -
 * zoom, 0 is the actual size and F fits it again.
 */
export const FromTheKeyboard = meta.story({
  play: async ({ canvas, canvasElement }) => {
    await loadedImage(canvasElement);
    for (const name of ["Zoom out", "Zoom in", "Fit", "Actual size"]) {
      await userEvent.tab();
      await expect(canvas.getByRole("button", { name })).toHaveFocus();
    }
    await userEvent.tab();
    await expect(canvas.getByRole("group", { name: "assets/logo.png" })).toHaveFocus();

    await userEvent.keyboard("0");
    await waitFor(() => expect(percentShown(canvasElement)).toBe(100));
    await userEvent.keyboard("+");
    await waitFor(() => expect(percentShown(canvasElement)).toBe(125));
    await userEvent.keyboard("--");
    await waitFor(() => expect(percentShown(canvasElement)).toBe(75));
    await userEvent.keyboard("f");
    await expect(canvas.getByRole("button", { name: "Fit" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  },
});

/** An image smaller than the tab fits at its actual size: fitting never enlarges it. */
export const ASmallImage = meta.story({
  render: (args) => (
    <div className="h-[640px] w-[900px] overflow-hidden rounded-lg border">
      <ImageView {...args} />
    </div>
  ),
  play: async ({ canvas, canvasElement }) => {
    await loadedImage(canvasElement);
    await waitFor(() => expect(percentShown(canvasElement)).toBe(100));
    await expect(canvas.getByRole("button", { name: "Fit" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  },
});

/** Bytes that aren't an image the browser can draw: the tab says so, and nothing zooms. */
export const CantBeShown = meta.story({
  args: { src: "data:image/png;base64,AAAA", path: "assets/broken.png" },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("assets/broken.png couldn't be shown.", undefined, slow),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Zoom in" })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: "Fit" })).toBeDisabled();
  },
});
