import { Toaster } from "@loom/ui/components/sonner";
import { expect, fn, screen, waitFor } from "storybook/test";
import preview from "../../.storybook/preview";
import { host } from "../host.ts";
import { StartAtSignInSection } from "./start-at-sign-in-section.tsx";

/** The page in the desktop window, whose system has the switch at `on`. */
function inDesktopApp(on: boolean | null, set = async (next: boolean) => next) {
  return () => {
    const browser = host.startAtSignIn;
    host.startAtSignIn = {
      read: fn(async () => on).mockName("read"),
      set: fn(set).mockName("set"),
    };
    return () => {
      host.startAtSignIn = browser;
    };
  };
}

const meta = preview.meta({ component: StartAtSignInSection });

const name = "Start Loom when I sign in";

/** As it is at first. */
export const Off = meta.story({
  beforeEach: inDesktopApp(false),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("switch", { name })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  },
});

/** A click on it, or on its label, turns it on. */
export const TurnedOn = meta.story({
  beforeEach: inDesktopApp(false),
  play: async ({ canvas, userEvent }) => {
    const toggle = await canvas.findByRole("switch", { name });
    await userEvent.click(canvas.getByText(name));
    await expect(host.startAtSignIn!.set).toHaveBeenCalledWith(true);
    await expect(toggle).toHaveAttribute("aria-checked", "true");
  },
});

/** The system refuses the change: the switch goes back, and Loom says so. */
export const Refused = meta.story({
  render: () => (
    <>
      <StartAtSignInSection />
      <Toaster />
    </>
  ),
  beforeEach: inDesktopApp(false, () => Promise.reject(new Error("The registry is locked"))),
  play: async ({ canvas, userEvent }) => {
    const toggle = await canvas.findByRole("switch", { name });
    await userEvent.click(toggle);
    const toast = await screen.findByText("Couldn't change whether Loom starts when you sign in");
    // It fades in.
    await waitFor(() => expect(toast).toBeVisible());
    await expect(toggle).toHaveAttribute("aria-checked", "false");
  },
});

/** On a phone, a thumb can reach it. */
export const OnAPhone = meta.story({
  globals: { viewport: { value: "phone" } },
  beforeEach: inDesktopApp(true),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("switch", { name })).toBeVisible();
  },
});
