import type { Device, DoctorCheck } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, screen, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { seedSidebar } from "../../.storybook/sidebar-data.ts";
import { doctorReportWith } from "../../.storybook/story-data.ts";
import { DoctorSection } from "../doctor/doctor-section.tsx";
import { host } from "../host.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { orpc } from "../rpc/client.ts";
import { AppearanceSection } from "./appearance-section.tsx";
import { devicesQuery } from "./devices-query.ts";
import { DevicesSection } from "./devices-section.tsx";
import { KeyboardSection } from "./keyboard-section.tsx";
import { RemoteAccessSection } from "./remote-access-section.tsx";
import { settingsQuery } from "./settings-query.ts";
import { ThemeSection } from "./theme-section.tsx";
import { WorktreesSection } from "./worktrees-section.tsx";

// Each section of Settings by itself, then the page. The branch prefix and
// "Start Loom when I sign in" have stories of their own.

const mod = detectPlatform() === "mac" ? "Meta" : "Control";

const phone: Device = {
  id: "de000000-0000-4000-8000-000000000001",
  name: "Pixel",
  signedInAt: new Date(2026, 8, 3).getTime(),
  lastSeenAt: Date.now() - 5 * 60_000,
  lastSeenFrom: null,
  push: true,
};
const tablet: Device = {
  ...phone,
  id: "de000000-0000-4000-8000-000000000002",
  name: "Safari on iPad",
  lastSeenAt: Date.now() - 26 * 60 * 60_000,
  push: false,
};

function seedDevices(queryClient: QueryClient) {
  queryClient.setQueryData(devicesQuery.queryKey, [phone, tablet]);
  queryClient.setQueryData(orpc.device.self.queryKey(), { deviceId: null });
  // Far off, so the time in the picture stays, and the link never expires in a run.
  queryClient.setMutationDefaults(orpc.device.link.mutationKey(), {
    mutationFn: async () => ({
      url: "https://desk.example-tailnet.ts.net/login#kP3xT9vQ2mWz7LrB4nYc8A",
      expiresAt: new Date(2099, 0, 1, 14, 30).getTime(),
    }),
  });
}

const meta = preview.meta({
  beforeEach: seeded((queryClient) => {
    const undo = seedSidebar(queryClient);
    seedDevices(queryClient);
    return undo;
  }),
});

/** Light, dark, or as the system has it; the pick is saved. */
export const Appearance = meta.story({
  render: () => <AppearanceSection />,
  play: async ({ canvas, loaded, userEvent }) => {
    const choices = within(canvas.getByRole("group", { name: "Appearance" }));
    await expect(choices.getByRole("button", { name: "System", pressed: true })).toBeVisible();
    await userEvent.click(choices.getByRole("button", { name: "Dark" }));
    await expect(await choices.findByRole("button", { name: "Dark", pressed: true })).toBeVisible();
    await expect(
      (loaded.queryClient as QueryClient).getQueryData(settingsQuery.queryKey)?.appearance,
    ).toBe("dark");
  },
});

/** The three Loom ships, in their order; the pick is saved. */
export const Theme = meta.story({
  render: () => <ThemeSection />,
  play: async ({ canvas, loaded, userEvent }) => {
    const themes = within(canvas.getByRole("group", { name: "Theme" }));
    const names = themes.getAllByRole("button").map((button: HTMLElement) => button.textContent);
    await expect(names).toEqual(["Loom", "Sepia", "Contrast"]);
    await expect(themes.getByRole("button", { name: "Loom", pressed: true })).toBeVisible();
    await userEvent.click(themes.getByRole("button", { name: "Sepia" }));
    await expect(await themes.findByRole("button", { name: "Sepia", pressed: true })).toBeVisible();
    await expect(
      (loaded.queryClient as QueryClient).getQueryData(settingsQuery.queryKey)?.theme,
    ).toBe("sepia");
  },
});

const goToSettings = "Change the shortcut for Go to Settings";

/** Every action with its shortcut. One that was changed can go back to its default. */
export const Keyboard = meta.story({
  render: () => <KeyboardSection />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: goToSettings }));
    await userEvent.keyboard(`{${mod}>}{Shift>}s{/Shift}{/${mod}}`);
    const shortcut = canvas.getByTestId("shortcut-go.settings");
    await waitFor(() => expect(shortcut).toHaveTextContent(/S$/));
    await expect(
      canvas.getByRole("button", { name: "Reset the shortcut for Go to Settings" }),
    ).toBeVisible();
  },
});

/** A new shortcut is being pressed: the row waits for it. */
export const PressingAShortcut = meta.story({
  render: () => <KeyboardSection />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: goToSettings }));
    await expect(canvas.getByRole("button", { name: "Press a shortcut…" })).toHaveFocus();
  },
});

/** The shortcut belongs to another action: the row says which, and keeps its own. */
export const AShortcutThatIsTaken = meta.story({
  render: () => <KeyboardSection />,
  play: async ({ canvas, userEvent }) => {
    const before = canvas.getByTestId("shortcut-go.settings").textContent;
    await userEvent.click(canvas.getByRole("button", { name: goToSettings }));
    await userEvent.keyboard(`{${mod}>}k{/${mod}}`);
    await expect(await canvas.findByRole("alert")).toHaveTextContent(
      /is already the shortcut for "Search places and actions"/,
    );
    await expect(canvas.getByTestId("shortcut-go.settings").textContent).toBe(before);
  },
});

/** Where new Worktrees go, and what their branches start with. */
export const Worktrees = meta.story({
  render: () => <WorktreesSection />,
  play: async ({ canvas, loaded, userEvent }) => {
    const root = canvas.getByRole("textbox", { name: "Worktree root" });
    await userEvent.type(root, "D:\\loom-worktrees");
    const field = within(canvas.getByRole("region", { name: "Worktree root" }));
    await userEvent.click(field.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(
        (loaded.queryClient as QueryClient).getQueryData(settingsQuery.queryKey)?.worktreeRoot,
      ).toBe("D:\\loom-worktrees"),
    );
    await expect(canvas.getByText("pascalklassen/fix-the-login")).toBeVisible();
  },
});

/** The browsers signed in, in the desktop app, which also has this computer's own switch. */
export const Devices = meta.story({
  render: () => <DevicesSection />,
  beforeEach: () => {
    const browser = host.startAtSignIn;
    host.startAtSignIn = { read: async () => true, set: async (on) => on };
    return () => {
      host.startAtSignIn = browser;
    };
  },
  play: async ({ canvas }) => {
    const devices = within(canvas.getByRole("list", { name: "Devices" }));
    await expect(devices.getAllByRole("listitem")).toHaveLength(2);
    await expect(devices.getByText("Notifications on")).toBeVisible();
    await expect(
      await canvas.findByRole("switch", { name: "Start Loom when I sign in", checked: true }),
    ).toBeVisible();
  },
});

/** The code another device scans to sign in. */
export const ADevicesCode = meta.story({
  render: () => <DevicesSection />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Open on another device" }));
    const dialog = await screen.findByRole("dialog", { name: "Open on another device" });
    await expect(
      await within(dialog).findByRole("img", { name: "Sign-in link for another device" }),
    ).toBeVisible();
    await waitFor(() => expect(dialog.getAnimations()).toHaveLength(0));
  },
});

/** Loom's address for a phone. One that can't be right is refused, with why. */
export const RemoteAccess = meta.story({
  render: () => <RemoteAccessSection />,
  play: async ({ canvas, userEvent }) => {
    const field = canvas.getByRole("textbox", { name: "Remote access" });
    await userEvent.type(field, "http://desk.example-tailnet.ts.net");
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await expect(field).toHaveAccessibleDescription("A public origin must start with https://.");
    await expect(field).toHaveAttribute("aria-invalid", "true");
  },
});

/** Everything Loom needs is there. */
export const DoctorWithEverythingFine = meta.story({
  render: () => <DoctorSection />,
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Everything Loom needs is in place.")).toBeVisible();
    await expect(canvas.queryByRole("img", { name: "Failed" })).toBeNull();
  },
});

const signedOut: DoctorCheck = {
  id: "gh",
  title: "GitHub CLI",
  status: "fail",
  detail:
    "gh isn't signed in to github.com. It is needed only to land workspaces through pull requests.",
  fix: "Run `gh auth login` in a terminal, then check again.",
  action: null,
};
const scanned: DoctorCheck = {
  id: "defender",
  title: "Windows Defender exclusion",
  status: "fail",
  detail:
    "D:\\loom-worktrees isn't excluded from Defender's scanning. Defender scans every file a build writes in a Worktree, which can make installs and builds several times slower.",
  fix: "Add the exclusion: Windows asks for an administrator's approval. Only the Worktree root is excluded, never your Projects.",
  action: "add-defender-exclusion",
};

/** Two problems, each with its fix, one of which Loom can make itself. */
export const DoctorWithTwoProblems = meta.story({
  render: () => <DoctorSection />,
  beforeEach: seeded((queryClient) =>
    queryClient.setQueryData(orpc.doctor.run.queryKey(), doctorReportWith(signedOut, scanned)),
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByText("2 of 8 need attention.")).toBeVisible();
    // The command is set as one, without its backticks.
    await expect(canvas.getByText("gh auth login")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Add the exclusion" })).toBeEnabled();
  },
});

const settingsPage = appAt("/settings");

/** The whole page on a phone: nothing scrolls sideways. */
export const OnAPhone = meta.story({
  ...settingsPage,
  parameters: { ...settingsPage.parameters, layout: "fullscreen" },
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas }) => {
    await canvas.findByRole("heading", { name: "Settings", level: 1 });
    const main = canvas.getByRole("main");
    await expect(main.scrollWidth).toBeLessThanOrEqual(main.clientWidth);
  },
});
