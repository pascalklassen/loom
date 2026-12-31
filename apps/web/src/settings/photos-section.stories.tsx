import { expect, waitFor } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import type { SamplePhotoServer } from "../photos/photo-samples.ts";
import { PhotosSection } from "./photos-section.tsx";

// Settings → Photos: the key for Pexels, which goes in and never comes out.

const meta = preview.meta({ component: PhotosSection });

type Loaded = Record<string, unknown>;
const photosOf = (loaded: Loaded) => loaded.photos as SamplePhotoServer;
const noKey = ({ loaded }: { loaded: Loaded }) => {
  photosOf(loaded).key = null;
};

/** The first key: Loom keeps it once Pexels takes it. */
export const WithoutAKey = meta.story({
  beforeEach: noKey,
  play: async ({ canvas, loaded, userEvent }) => {
    await expect(await canvas.findByRole("link", { name: "pexels.com/api" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Save" })).toBeDisabled();
    await userEvent.type(canvas.getByLabelText("Pexels key"), " 563492ad {Enter}");
    await expect(await canvas.findByText("Your Pexels key is saved.")).toBeVisible();
    await expect(photosOf(loaded).key).toBe("563492ad");
  },
});

/** One that is there shows no letter of itself, and can go. */
export const Kept = meta.story({
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Your Pexels key is saved.")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Remove key" })).toBeEnabled();
  },
});

export const Removed = meta.story({
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Remove key" }));
    await expect(await canvas.findByLabelText("Pexels key")).toHaveValue("");
    await expect(photosOf(loaded).key).toBeNull();
  },
});

/** Pexels knows it not: nothing is kept, and what was typed stays to be put right. */
export const WrongKey = meta.story({
  beforeEach: ({ loaded }) => {
    noKey({ loaded });
    photosOf(loaded).trouble = "wrong-key";
  },
  play: async ({ canvas, userEvent }) => {
    const field = await canvas.findByLabelText("Pexels key");
    await userEvent.type(field, "nonsense{Enter}");
    await expect(await canvas.findByRole("alert")).toHaveTextContent(
      "Pexels doesn't take this key.",
    );
    await expect(field).toHaveValue("nonsense");
    await waitFor(() => expect(field).toBeInvalid());
  },
});

/** While Pexels is asked about it. */
export const Checking = meta.story({
  beforeEach: ({ loaded }) => {
    noKey({ loaded });
    photosOf(loaded).busy = new Promise(() => {});
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(await canvas.findByLabelText("Pexels key"), "563492ad{Enter}");
    await expect(await canvas.findByRole("button", { name: "Checking…" })).toBeDisabled();
  },
});

export const InGerman = meta.story({
  beforeEach: noKey,
  globals: { language: "de-DE" },
  play: async ({ canvas }) => {
    await expect(await canvas.findByLabelText("Pexels-Schlüssel")).toBeVisible();
  },
});
