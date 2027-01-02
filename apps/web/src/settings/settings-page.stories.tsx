import {
  defaultSettings,
  readTheme,
  type Device,
  type DoctorCheck,
  type OwnTheme,
  type Settings,
} from "@loom/contract";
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
import { FormatsSection } from "./formats-section.tsx";
import { KeyboardSection } from "./keyboard-section.tsx";
import { LanguageSection } from "./language-section.tsx";
import { ownThemesQuery } from "./own-themes.ts";
import { RemoteAccessSection } from "./remote-access-section.tsx";
import { saveSettingsKey } from "./save-settings.ts";
import { registerSettingsMutation, settingsQuery } from "./settings-query.ts";
import { ThemeSection } from "./theme-section.tsx";
import { WorktreesSection } from "./worktrees-section.tsx";

// Each section of Settings by itself, then the page. The branch prefix and
// "Start Loom when I sign in" have stories of their own.

/** Settles the call `Refused` has the server refuse. */
let refusing: PromiseWithResolvers<never>;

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

/** Each language in its own words, whichever is spoken; the pick is saved. */
export const LanguageOfLoom = meta.story({
  render: () => <LanguageSection />,
  play: async ({ canvas, loaded, userEvent }) => {
    const choices = within(canvas.getByRole("group", { name: "Language" }));
    await expect(choices.getByRole("button", { name: "English", pressed: true })).toBeVisible();
    await userEvent.click(choices.getByRole("button", { name: "Deutsch" }));
    await expect(
      await choices.findByRole("button", { name: "Deutsch", pressed: true }),
    ).toBeVisible();
    await expect(
      (loaded.queryClient as QueryClient).getQueryData(settingsQuery.queryKey)?.language,
    ).toBe("de-DE");
  },
});

/** Whose way of writing numbers and dates, with what it comes to; the pick is saved. */
export const NumbersAndDates = meta.story({
  render: () => <FormatsSection />,
  play: async ({ canvas, loaded, userEvent }) => {
    const choices = within(canvas.getByRole("group", { name: "Numbers and dates" }));
    await expect(choices.getByRole("button", { name: "German", pressed: true })).toBeVisible();
    await expect(
      canvas.getByText("1.234,50 € on 5 Jan 2027, 18:07. Weeks begin on Monday."),
    ).toBeVisible();
    await userEvent.click(choices.getByRole("button", { name: "US" }));
    await expect(
      await canvas.findByText("€1,234.50 on Jan 5, 2027, 6:07 PM. Weeks begin on Sunday."),
    ).toBeVisible();
    await expect(
      (loaded.queryClient as QueryClient).getQueryData(settingsQuery.queryKey)?.formats,
    ).toBe("en-US");
  },
});

/**
 * The server refuses a pick while another window picks a theme: the one goes back to
 * what it was, and the other stays.
 */
export const Refused = meta.story({
  ...appAt("/settings"),
  beforeEach: ({ loaded }) => {
    const queryClient = loaded.queryClient as QueryClient;
    registerSettingsMutation(queryClient);
    queryClient.setMutationDefaults(saveSettingsKey, {
      ...queryClient.getMutationDefaults(saveSettingsKey),
      mutationFn: () => refusing.promise,
    });
    refusing = Promise.withResolvers();
  },
  play: async ({ canvas, loaded, userEvent }) => {
    const pressed = async (group: string, name: string) =>
      within(await canvas.findByRole("group", { name: group })).findByRole("button", {
        name,
        pressed: true,
      });
    const choices = within(await canvas.findByRole("group", { name: "Appearance" }));
    await userEvent.click(choices.getByRole("button", { name: "Dark" }));
    await expect(await pressed("Appearance", "Dark")).toBeVisible();
    (loaded.queryClient as QueryClient).setQueryData<Settings>(settingsQuery.queryKey, (now) => ({
      ...now!,
      theme: "github",
    }));
    await expect(await pressed("Theme", "GitHub")).toBeVisible();
    refusing.reject(new Error("The database is locked"));
    const toast = await screen.findByText("Couldn't save the setting");
    await waitFor(() => expect(toast).toBeVisible());
    await expect(screen.getByText("The database is locked.")).toBeVisible();
    await expect(await pressed("Appearance", "System")).toBeVisible();
    await expect(await pressed("Theme", "GitHub")).toBeVisible();
  },
});

/** The four Loom ships, in their order; the pick is saved. */
export const Theme = meta.story({
  render: () => <ThemeSection />,
  play: async ({ canvas, loaded, userEvent }) => {
    const themes = within(canvas.getByRole("group", { name: "Theme" }));
    const names = themes.getAllByRole("button").map((button: HTMLElement) => button.textContent);
    await expect(names).toEqual(["Loom", "Notion", "GitHub", "Atom One"]);
    await expect(themes.getByRole("button", { name: "Loom", pressed: true })).toBeVisible();
    await userEvent.click(themes.getByRole("button", { name: "Atom One" }));
    await expect(
      await themes.findByRole("button", { name: "Atom One", pressed: true }),
    ).toBeVisible();
    await expect(
      (loaded.queryClient as QueryClient).getQueryData(settingsQuery.queryKey)?.theme,
    ).toBe("atom-one");
  },
});

const themesFolder = "C:\\Users\\me\\loom\\themes";

/** A file of the person's own, as the server reads it. */
function ownTheme(
  id: string,
  file: { name: string } & Record<string, unknown>,
  problems: OwnTheme["problems"] = [],
): OwnTheme {
  const path = `${themesFolder}\\${id}`;
  return { id, name: file.name, path, broken: null, theme: readTheme(file).theme, problems };
}

const dusk = ownTheme("dusk.json", {
  name: "Dusk",
  roundness: 4,
  light: { page: "#fdfcfa", text: "#33302b" },
  dark: { page: "#1b1a22", text: "#dcd9e4" },
});
/** A file that was broken when Loom started. */
const neverWorked = (id: string): OwnTheme => ({
  id,
  name: id.replace(/\.json$/, ""),
  path: `${themesFolder}\\${id}`,
  theme: null,
  broken: { line: 4, message: 'A comma is missing before `"light"`.' },
  problems: [],
});
const longPath = "C:\\Users\\a-longer-name\\loom\\themes\\my-theme.json";
const longName = "the-one-for-late-evenings-and-very-early-mornings.json";
const newsprint = ownTheme("newsprint.json", { name: "Newsprint", fonts: { page: "Georgia" } });

/** Pages in a serif Loom brings, which no theme it ships uses. */
const essays = ownTheme("essays.json", {
  name: "Essays",
  roundness: 6,
  density: "roomy",
  fonts: { page: "Literata" },
  light: { page: "#ffffff", text: "#37352f" },
});

/** Settings with these files in the themes folder, and one of the ids picked. */
const withThemes = (picked: string, ...own: OwnTheme[]) =>
  seeded((queryClient) => {
    queryClient.setQueryData(ownThemesQuery.queryKey, own);
    queryClient.setQueryData(settingsQuery.queryKey, { ...defaultSettings, theme: picked });
  });

/** The paragraph with this path, whose parts are elements of their own. */
const fileAt = (path: string) => (_text: string, element: Element | null) =>
  element?.tagName === "P" && element.textContent === path;

/** The person's own beside the four; the picked one says where its file is. */
export const AThemeOfYourOwn = meta.story({
  render: () => <ThemeSection />,
  beforeEach: withThemes("dusk.json", newsprint, dusk),
  play: async ({ canvas }) => {
    const themes = within(canvas.getByRole("group", { name: "Theme" }));
    const names = themes.getAllByRole("button").map((button: HTMLElement) => button.textContent);
    await expect(names).toEqual(["Loom", "Notion", "GitHub", "Atom One", "Dusk", "Newsprint"]);
    await expect(themes.getByRole("button", { name: "Dusk", pressed: true })).toBeVisible();
    // Nothing is wrong with the other, so it takes no room.
    const files = within(canvas.getByRole("list", { name: "Your Themes" }));
    await expect(files.getAllByRole("heading", { level: 3 })).toHaveLength(1);
    await expect(files.getByText(fileAt(`${themesFolder}\\dusk.json`))).toBeVisible();
    await expect(files.getByText(/Every open Loom follows/)).toBeVisible();
  },
});

/** "New Theme" starts from the one that shows, and answers with where the file is. */
export const NewTheme = meta.story({
  render: () => <ThemeSection />,
  beforeEach: [
    withThemes("essays.json", essays),
    seeded((queryClient) =>
      queryClient.setMutationDefaults(orpc.theme.create.mutationKey(), {
        mutationFn: async (values: unknown) => {
          const made = ownTheme("my-theme.json", { name: "My theme", ...(values as object) });
          queryClient.setQueryData(ownThemesQuery.queryKey, [essays, made]);
          queryClient.setQueryData(settingsQuery.queryKey, { ...defaultSettings, theme: made.id });
          return made;
        },
      }),
    ),
  ],
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "New Theme" }));
    await expect(
      await canvas.findByRole("button", { name: "My theme", pressed: true }),
    ).toBeVisible();
    await expect(canvas.getByText(fileAt(`${themesFolder}\\my-theme.json`))).toBeVisible();
    const made = (loaded.queryClient as QueryClient)
      .getQueryData(ownThemesQuery.queryKey)!
      .find(({ id }) => id === "my-theme.json");
    await expect(made?.theme).toMatchObject({
      roundness: 6,
      density: "roomy",
      fonts: { page: "Literata" },
      light: { page: "#ffffff", text: "#37352f" },
    });
  },
});

/** A file that can't be read, and its line: the last version that worked stays. */
export const ABrokenTheme = meta.story({
  render: () => <ThemeSection />,
  beforeEach: withThemes("dusk.json", {
    ...dusk,
    broken: { line: 4, message: 'A comma is missing before `"light"`.' },
  }),
  play: async ({ canvas }) => {
    await expect(
      canvas.getByText(/Can't read it, line 4\. A comma is missing before/),
    ).toHaveTextContent('before "light". Loom keeps the last version that worked.');
  },
});

/** Broken since Loom started, so no version worked yet: Loom's own shows in its place. */
export const AThemeBrokenSinceTheStart = meta.story({
  render: () => <ThemeSection />,
  beforeEach: withThemes("dusk.json", neverWorked("dusk.json")),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "dusk", pressed: true })).toBeVisible();
    await expect(canvas.getByText(/Every open Loom follows/)).toBeVisible();
    await expect(canvas.getByText(/Can't read it, line 4\./)).toHaveTextContent(
      'before "light". Loom shows its own Theme until the file is fixed.',
    );
  },
});

/** One that isn't picked is listed for its trouble alone: nothing in Loom hangs on it. */
export const ABrokenThemeThatIsNotPicked = meta.story({
  render: () => <ThemeSection />,
  beforeEach: withThemes("github", neverWorked("dusk.json")),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "GitHub", pressed: true })).toBeVisible();
    await expect(canvas.getByText(/Can't read it, line 4\./)).toHaveTextContent(
      /before "light"\.$/,
    );
    await expect(canvas.getByText("Change this file in any editor.")).toBeVisible();
  },
});

/** On a phone a path goes on after a `\`; only a name too long for a line breaks within. */
export const ThemeFilesOnAPhone = meta.story({
  render: () => <ThemeSection />,
  beforeEach: withThemes(
    "my-theme.json",
    { ...dusk, id: "my-theme.json", name: "My theme", path: longPath },
    neverWorked(longName),
  ),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas }) => {
    const short = canvas.getByText(fileAt(longPath));
    const lines = linesOf(short);
    await expect(lines.length).toBeGreaterThan(1);
    await expect(lines.at(-1)).toMatch(/(^|\\)my-theme\.json$/);
    for (const line of lines.slice(0, -1)) await expect(line).toMatch(/\\$/);
    const long = canvas.getByText(fileAt(neverWorked(longName).path));
    await expect(long.scrollWidth).toBeLessThanOrEqual(long.clientWidth);
  },
});

/** Two values Loom can't take: each is named, and only they fall back. */
export const AThemeWithTwoProblems = meta.story({
  render: () => <ThemeSection />,
  beforeEach: withThemes(
    "dusk.json",
    ownTheme(
      "dusk.json",
      {
        name: "Dusk",
        density: "tight",
        light: { page: "#ffffff", text: "#33302b", colour: "#8a4513" },
      },
      [
        { at: "density", message: "Use compact, normal or roomy." },
        { at: "light.colour", message: "Loom knows no value of this name." },
      ],
    ),
  ),
  play: async ({ canvas }) => {
    const problems = within(canvas.getByRole("list", { name: "Values that fall back" }));
    const lines = problems.getAllByRole("listitem").map((line: HTMLElement) => line.textContent);
    await expect(lines).toEqual([
      "density: Use compact, normal or roomy.",
      "light.colour: Loom knows no value of this name.",
    ]);
  },
});

/** Colors that miss AA are used as they are, and listed with their ratio, picked or not. */
export const AThemeThatIsHardToRead = meta.story({
  render: () => <ThemeSection />,
  beforeEach: withThemes(
    "loom",
    newsprint,
    ownTheme("fog.json", {
      name: "Fog",
      light: { page: "#f2f2f2", text: "#4a4a4a", secondary: "#8c8c8c" },
      dark: { page: "#222222", text: "#d0d0d0", link: "#4d6f94" },
    }),
  ),
  play: async ({ canvas, userEvent }) => {
    const light = within(canvas.getByRole("list", { name: "Hard to read in light" }));
    await expect(light.getByText("Secondary text on the page: 3,0:1, below 4,5:1")).toBeVisible();
    await expect(canvas.getByRole("list", { name: "Hard to read in dark" })).toBeVisible();
    await expect(canvas.queryByText(/Every open Loom follows/)).toBeNull();
    for (const more of canvas.getAllByRole("button", { name: /^Show \d+ more$/ })) {
      const list = more.previousElementSibling!;
      const shown = list.children.length;
      await userEvent.click(more);
      // The first line it showed is where the person goes on.
      await expect(list.children[shown]).toHaveFocus();
    }
    await expect(canvas.queryByRole("button", { name: /^Show \d+ more$/ })).toBeNull();
  },
});

/** Its file is gone: Loom's own shows, and it stays picked for when the file is back. */
export const AThemeThatIsGone = meta.story({
  render: () => <ThemeSection />,
  beforeEach: withThemes("dusk.json"),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "dusk", pressed: true })).toBeVisible();
    await expect(canvas.getByText(/is gone\. Loom shows its own Theme/)).toBeVisible();
  },
});

/** An element's text as its lines show it. */
function linesOf(element: HTMLElement): string[] {
  const lines: { top: number; text: string }[] = [];
  const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    for (const [at, letter] of [...node.textContent!].entries()) {
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + 1);
      const { top } = range.getBoundingClientRect();
      const line = lines.at(-1);
      if (line && Math.abs(line.top - top) < 2) line.text += letter;
      else lines.push({ top, text: letter });
    }
  }
  return lines.map(({ text }) => text);
}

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
      /is already the shortcut for “Search”/,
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

const german = { language: "de-DE" };

/** The whole page in German. */
export const InGerman = meta.story({
  ...settingsPage,
  parameters: { ...settingsPage.parameters, layout: "fullscreen" },
  globals: german,
  beforeEach: seeded((queryClient) =>
    queryClient.setQueryData<Settings>(settingsQuery.queryKey, {
      ...defaultSettings,
      language: "de-DE",
    }),
  ),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("heading", { name: "Einstellungen", level: 1 }),
    ).toBeVisible();
    const titles = within(canvas.getByRole("main"))
      .getAllByRole("heading", { level: 2 })
      .map((title: HTMLElement) => title.textContent);
    await expect(titles).toEqual([
      "Design",
      "Darstellung",
      "Sprache",
      "Zahlen und Datum",
      "Tastatur",
      "Worktrees",
      "Fotos",
      "Backups",
      "Export und Import",
      "Geräte",
      "Fernzugriff",
      "Doctor",
    ]);
    await expect(
      within(canvas.getByRole("group", { name: "Sprache" })).getByRole("button", {
        name: "Deutsch",
        pressed: true,
      }),
    ).toBeVisible();
  },
});

/** Its longer words on a phone. */
export const InGermanOnAPhone = meta.story({
  ...settingsPage,
  parameters: { ...settingsPage.parameters, layout: "fullscreen" },
  globals: { ...german, viewport: { value: "phone" } },
  play: async ({ canvas }) => {
    await canvas.findByRole("heading", { name: "Einstellungen", level: 1 });
    const main = canvas.getByRole("main");
    await expect(main.scrollWidth).toBeLessThanOrEqual(main.clientWidth);
  },
});

/** In German: the preview of a branch, with the name of the Workspace in it. */
export const WorktreesInGerman = meta.story({
  render: () => <WorktreesSection />,
  globals: german,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Keins" }));
    await expect(canvas.getByText(/^Ein Workspace namens/)).toHaveTextContent(
      "Ein Workspace namens „Login reparieren“ bekommt den Branch login-reparieren.",
    );
  },
});

/** In German: what a Theme's file has wrong, the colors that read badly among it. */
export const AThemeThatIsHardToReadInGerman = meta.story({
  render: () => <ThemeSection />,
  beforeEach: AThemeThatIsHardToRead.input.beforeEach!,
  globals: german,
  play: async ({ canvas }) => {
    const light = within(canvas.getByRole("list", { name: "Hell schlecht lesbar" }));
    await expect(light.getByText("Nebentext auf der Seite: 3,0:1, unter 4,5:1")).toBeVisible();
  },
});
