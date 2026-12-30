import type { QuickNoteShortcut as Shortcut } from "@loom/contract";
import { expect, fn, waitFor, type userEvent as user, type within } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { seedSidebar } from "../../.storybook/sidebar-data.ts";
import { host } from "../host.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { KeyboardSection } from "./keyboard-section.tsx";

// Settings → Keyboard in the desktop app, which has a shortcut for every program.

const platform = detectPlatform();
const mod = platform === "mac" ? "Meta" : "Control";
const name = "Quick note, from any program";

/** The page in the desktop window: how the system has the shortcut, and what it says of another. */
function inDesktopApp(
  state: Shortcut["state"],
  set = async (chord: string): Promise<Shortcut> => ({ chord, state: "on" }),
) {
  return () => {
    const browsers = host.quickNoteShortcut;
    host.quickNoteShortcut = {
      read: fn(async (): Promise<Shortcut> => ({ chord: "Mod+Alt+N", state })).mockName("read"),
      set: fn(set).mockName("set"),
    };
    return () => {
      host.quickNoteShortcut = browsers;
    };
  };
}

const meta = preview.meta({
  component: KeyboardSection,
  beforeEach: seeded(seedSidebar),
});

interface Story {
  canvas: ReturnType<typeof within>;
  userEvent: { click: typeof user.click; keyboard: (keys: string) => Promise<unknown> };
}
const shortcut = ({ canvas }: Story) => canvas.findByTestId("shortcut-quick-note");
/** Presses `keys` where the row waits for them. */
const change = async ({ canvas, userEvent }: Story, keys: string) => {
  await userEvent.click(
    await canvas.findByRole("button", { name: `Change the shortcut for ${name}` }),
  );
  await userEvent.keyboard(keys);
};

/** The system gave it to Loom. */
export const Free = meta.story({
  beforeEach: inDesktopApp("on"),
  play: async (story) => {
    await expect(await shortcut(story)).toHaveTextContent(/N$/);
    await expect(story.canvas.queryByRole("status")).toBeNull();
  },
});

/** Another program has it: the row says so, and that it can be changed. */
export const Taken = meta.story({
  beforeEach: inDesktopApp("taken"),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("status")).toHaveTextContent(
      /Another program has .*N, so it doesn't open the box\./,
    );
  },
});

/** On Wayland the desktop hands shortcuts out, and Loom isn't told how that went. */
export const TheDesktopDecides = meta.story({
  beforeEach: inDesktopApp("unsure"),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("status")).toHaveTextContent(
      "Your desktop decides whether this works. Its own settings for shortcuts may list it.",
    );
  },
});

/** Another one is asked for at once. */
export const Changed = meta.story({
  beforeEach: inDesktopApp("taken"),
  play: async (story) => {
    await story.canvas.findByRole("status");
    await change(story, `{${mod}>}{Shift>}{Alt>}q{/Alt}{/Shift}{/${mod}}`);
    await expect(host.quickNoteShortcut!.set).toHaveBeenCalledWith("Mod+Alt+Shift+Q");
    await waitFor(async () => expect(await shortcut(story)).toHaveTextContent(/Q$/));
    await expect(story.canvas.queryByRole("status")).toBeNull();
  },
});

/** Ctrl+C belongs to every program: the row says what is needed, and keeps its own. */
export const TooFewKeys = meta.story({
  beforeEach: inDesktopApp("on"),
  play: async (story) => {
    await change(story, `{${mod}>}c{/${mod}}`);
    await expect(await story.canvas.findByRole("alert")).toHaveTextContent(
      /^Use two modifier keys with a letter, a digit or a function key/,
    );
    await expect(host.quickNoteShortcut!.set).not.toHaveBeenCalled();
    await expect(await shortcut(story)).toHaveTextContent(/N$/);
  },
});

/** Loom has a use for it itself. */
export const LoomsOwn = meta.story({
  beforeEach: inDesktopApp("on"),
  play: async (story) => {
    // Any of Loom's that is made of keys the system would take.
    const keys = `{${mod}>}{Shift>}f{/Shift}{/${mod}}`;
    await change(story, keys);
    await expect(await story.canvas.findByRole("alert")).toHaveTextContent(
      /is already the shortcut for “/,
    );
    await expect(host.quickNoteShortcut!.set).not.toHaveBeenCalled();
  },
});

/** A browser can't take a shortcut from other programs, so it isn't there. */
export const InABrowser = meta.story({
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("list", { name: "Keyboard shortcuts" })).toBeVisible();
    await expect(canvas.queryByText(name)).toBeNull();
  },
});

export const TakenOnAPhone = meta.story({
  globals: { viewport: { value: "phone" } },
  beforeEach: inDesktopApp("taken"),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("status")).toBeVisible();
  },
});
