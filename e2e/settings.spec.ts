// Settings journeys: settings live on the server, so a change in one client
// shows in the other, and everything survives a restart.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import {
  addProject,
  appearance,
  desktopWindow,
  expect,
  launchApp,
  openBrowserTab,
  openSettings,
  pickInRow,
  sidebar,
  test,
  themeChoice,
  topBar,
  treeRow,
} from "./fixtures.ts";

const mod = process.platform === "darwin" ? "Meta" : "Control";
const settingsHeading = (page: Page) =>
  page.getByRole("main").getByRole("heading", { level: 1, name: "Settings", exact: true });
const favourites = (nav: Locator) => nav.getByRole("list", { name: "Favorites" }).getByRole("link");
const html = (page: Page) => page.locator("html");
/** The Projects in the sidebar, in its order. */
const treeProjects = async (page: Page) =>
  (await sidebar(page)).getByRole("link", { name: /^(older|newer)$/ });

test("changing the appearance in one client changes it in the other", async ({ app, window }) => {
  const { browser, tab } = await openBrowserTab(app);
  try {
    await openSettings(window);
    await appearance(window, "Dark").click();
    await expect(html(tab)).toHaveClass(/\bdark\b/);
    await expect(html(window)).toHaveClass(/\bdark\b/);

    await openSettings(tab);
    await expect(appearance(tab, "Dark")).toHaveAttribute("aria-pressed", "true");
    await appearance(tab, "Light").click();
    await expect(html(window)).toHaveClass(/\blight\b/);
    await expect(appearance(window, "Light")).toHaveAttribute("aria-pressed", "true");
  } finally {
    await browser.close();
  }
});

test("favourites added in two windows at once are both kept", async ({ app, window, repo }) => {
  await addProject(window, await repo("older"));
  await addProject(window, await repo("newer"));
  const { browser, tab } = await openBrowserTab(app);
  try {
    // What the server tells the tab is still on its way when the tab adds its own.
    const late: (() => void)[] = [];
    let isLate = false;
    await tab.routeWebSocket(/\/ws$/, (socket) => {
      const server = socket.connectToServer();
      server.onMessage((message) => {
        if (isLate) late.push(() => socket.send(message));
        else socket.send(message);
      });
    });
    await tab.reload();
    const tabsTree = await sidebar(tab);
    await expect(treeRow(tabsTree, "newer")).toBeVisible();
    isLate = true;
    await pickInRow(window, "older", "Add to favorites");
    await expect(favourites(await sidebar(window))).toHaveText([/^older/]);
    await pickInRow(tab, "newer", "Add to favorites");
    await expect(favourites(tabsTree)).toHaveText([/^newer/]);
    isLate = false;
    for (const send of late) send();
    for (const page of [window, tab]) {
      await expect(favourites(await sidebar(page))).toHaveText([/^older/, /^newer/]);
    }
  } finally {
    await browser.close();
  }
});

test("changing the theme in one client changes it in the other, in both appearances", async ({
  userData,
}) => {
  // As far from Loom's own as a file can be, in a home of the test's.
  const home = join(userData, "home");
  const themes = join(home, "loom", "themes");
  mkdirSync(themes, { recursive: true });
  const strong = {
    name: "Strong",
    roundness: 0,
    shadows: 0,
    light: { page: "#fffbe6", text: "#000000", line: "#000000" },
    dark: { page: "#000000", text: "#ffffff", line: "#ffffff" },
  };
  writeFileSync(join(themes, "strong.json"), JSON.stringify(strong));
  const app = await launchApp(userData, { env: { HOME: home, USERPROFILE: home } });
  const window = await desktopWindow(app);
  const { browser, tab } = await openBrowserTab(app);
  try {
    await openSettings(window);
    await openSettings(tab);
    for (const [name, side] of [
      ["Light", "light"],
      ["Dark", "dark"],
    ] as const) {
      await appearance(window, name).click();
      await themeChoice(window, "Strong").click();
      const background = side === "dark" ? "rgb(0, 0, 0)" : "rgb(255, 251, 230)";
      for (const page of [window, tab]) {
        await expect(page.locator("body")).toHaveCSS("background-color", background);
        await expect(themeChoice(page, "Strong")).toHaveCSS("border-radius", "0px");
        await expect(themeChoice(page, "Strong")).toHaveAttribute("aria-pressed", "true");
      }
      await themeChoice(tab, "Loom").click();
      await expect(themeChoice(window, "Loom")).toHaveCSS("border-radius", "8px");
    }
  } finally {
    await browser.close();
    await app.close();
  }
});

test("a reload shows the chosen side and theme from the first paint, before the app has loaded", async ({
  ui,
}) => {
  await openSettings(ui);
  // Each side once, so one of them is not the system's.
  for (const [theme, name, side, page, text] of [
    ["Loom", "Dark", "dark", "rgb(25, 25, 25)", "rgb(217, 216, 213)"],
    ["Loom", "Light", "light", "rgb(255, 255, 255)", "rgb(56, 55, 52)"],
    ["Atom One", "Light", "light", "rgb(250, 250, 250)", "rgb(56, 58, 66)"],
    ["Atom One", "Dark", "dark", "rgb(40, 44, 52)", "rgb(171, 178, 191)"],
  ] as const) {
    await themeChoice(ui, theme).click();
    await appearance(ui, name).click();
    await expect(themeChoice(ui, theme)).toHaveAttribute("aria-pressed", "true");
    await expect(html(ui)).toHaveClass(new RegExp(`\\b${side}\\b`));
    // Without the app's code, what shows is what the page painted first.
    await ui.route("**/assets/*.js", (route) => route.abort());
    await ui.reload();
    await expect(ui.locator("#root")).toBeEmpty();
    await expect(html(ui)).toHaveClass(side);
    await expect(ui.locator("body")).toHaveCSS("background-color", page);
    await expect(ui.locator("body")).toHaveCSS("color", text);
    await ui.unroute("**/assets/*.js");
    await ui.reload();
    await expect(settingsHeading(ui)).toBeVisible();
  }
});

test("a theme of one's own: made in Settings, changed in its file, and kept when that breaks", async ({
  userData,
}) => {
  // Its file goes into a home of the test's, not into the person's.
  const home = join(userData, "home");
  mkdirSync(home);
  const app = await launchApp(userData, { env: { HOME: home, USERPROFILE: home } });
  const window = await desktopWindow(app);
  const { browser, tab } = await openBrowserTab(app);
  try {
    await openSettings(window);
    await appearance(window, "Light").click();
    await themeChoice(window, "Atom One").click();
    await window.getByRole("button", { name: "New Theme" }).click();
    await expect(themeChoice(window, "My theme")).toHaveAttribute("aria-pressed", "true");
    const path = join(home, "loom", "themes", "my-theme.json");
    await expect(window.getByText(path)).toBeVisible();
    await expect(window.getByText(/^Hard to read/)).toHaveCount(0);

    const theme = JSON.parse(readFileSync(path, "utf8"));
    theme.light.page = "#e0f0ff";
    writeFileSync(path, JSON.stringify(theme, null, 2));
    for (const page of [window, tab]) {
      await expect(page.locator("body")).toHaveCSS("background-color", "rgb(224, 240, 255)");
    }

    // A reload shows it from the first paint, and it stays once the app has loaded.
    await tab.route("**/assets/*.js", (route) => route.abort());
    await tab.reload();
    await expect(tab.locator("#root")).toBeEmpty();
    await expect(tab.locator("body")).toHaveCSS("background-color", "rgb(224, 240, 255)");
    await tab.unroute("**/assets/*.js");
    await tab.reload();
    await topBar(tab).waitFor();

    writeFileSync(
      path,
      JSON.stringify(theme, null, 2).replace('"density": "compact",', '"density"'),
    );
    for (const page of [window, tab]) {
      await expect(page.getByText(/Can't read my-theme\.json, line 6\./)).toBeVisible();
      await expect(page.locator("body")).toHaveCSS("background-color", "rgb(224, 240, 255)");
    }
    await expect(window.getByText(/Can't read it, line 6\./)).toBeVisible();
    writeFileSync(path, JSON.stringify(theme, null, 2));
    for (const page of [window, tab]) {
      await expect(page.getByText(/Can't read/)).toHaveCount(0);
    }
  } finally {
    await browser.close();
    await app.close();
  }
});

test("the appearance, the theme, a shortcut and the Project order survive a restart", async ({
  userData,
  repo,
}) => {
  const first = await launchApp(userData);
  const window = await desktopWindow(first);
  await addProject(window, await repo("older"));
  await addProject(window, await repo("newer"));
  // The row's menu does what a drag does.
  await pickInRow(window, "newer", "Move up");
  await expect(await treeProjects(window)).toHaveText([/^newer/, /^older/]);

  await openSettings(window);
  await appearance(window, "Dark").click();
  await themeChoice(window, "GitHub").click();
  await window.getByRole("button", { name: "Change the shortcut for Go to Settings" }).click();
  await window.keyboard.press(`${mod}+Shift+S`);
  await expect(window.getByTestId("shortcut-go.settings")).toHaveText(
    process.platform === "darwin" ? "⌘⇧S" : "Ctrl+Shift+S",
  );
  await first.close();

  const second = await launchApp(userData);
  try {
    const again = await desktopWindow(second);
    await expect(html(again)).toHaveClass(/\bdark\b/);
    await expect(again.locator("body")).toHaveCSS("background-color", "rgb(33, 40, 48)");
    await expect(await treeProjects(again)).toHaveText([/^newer/, /^older/]);
    await expect.poll(() => again.evaluate("document.hasFocus()")).toBe(true);
    // The look is drawn from a local hint before the settings arrive, so the
    // first press can come before the shortcut is known: press until it is.
    await expect(async () => {
      await again.keyboard.press(`${mod}+Shift+S`);
      await expect(settingsHeading(again)).toBeVisible({ timeout: 1_000 });
    }).toPass();
  } finally {
    await second.close();
  }
});

test("a language chosen in Settings is spoken at once, and after a reload", async ({ ui }) => {
  await openSettings(ui);
  await ui.getByRole("button", { name: "Deutsch", exact: true }).click();
  const title = ui.getByRole("main").getByRole("heading", { level: 1, name: "Einstellungen" });
  await expect(title).toBeVisible();
  await expect(html(ui)).toHaveAttribute("lang", "de-DE");
  const german = ui
    .getByRole("group", { name: "Sprache" })
    .getByRole("button", { name: "Deutsch", pressed: true });
  await expect(german).toBeFocused();
  await ui.reload();
  await expect(title).toBeVisible();
  await ui.getByRole("button", { name: "English", exact: true }).click();
  await expect(settingsHeading(ui)).toBeVisible();
});
