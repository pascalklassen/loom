// Settings journeys: settings live on the server, so a change in one client
// shows in the other, and everything survives a restart.

import type { Page } from "@playwright/test";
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
} from "./fixtures.ts";

const mod = process.platform === "darwin" ? "Meta" : "Control";
const settingsHeading = (page: Page) =>
  page.getByRole("main").getByRole("heading", { level: 1, name: "Settings", exact: true });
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

test("a reload shows the chosen side from the first paint, before the app has loaded", async ({
  ui,
}) => {
  await openSettings(ui);
  // Each side once, so one of them is not the system's.
  for (const [name, side, page] of [
    ["Dark", "dark", "rgb(25, 25, 25)"],
    ["Light", "light", "rgb(255, 255, 255)"],
  ] as const) {
    await appearance(ui, name).click();
    await expect(html(ui)).toHaveClass(new RegExp(`\\b${side}\\b`));
    // Without the app's code, what shows is what the page painted first.
    await ui.route("**/assets/*.js", (route) => route.abort());
    await ui.reload();
    await expect(ui.locator("#root")).toBeEmpty();
    await expect(html(ui)).toHaveClass(side);
    await expect(ui.locator("body")).toHaveCSS("background-color", page);
    await ui.unroute("**/assets/*.js");
    await ui.reload();
    await expect(settingsHeading(ui)).toBeVisible();
  }
});

test("the appearance, a shortcut and the Project order survive a restart", async ({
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
    await expect(await treeProjects(again)).toHaveText([/^newer/, /^older/]);
    await expect.poll(() => again.evaluate("document.hasFocus()")).toBe(true);
    // The theme is drawn from a local hint before the settings arrive, so the
    // first press can come before the shortcut is known: press until it is.
    await expect(async () => {
      await again.keyboard.press(`${mod}+Shift+S`);
      await expect(settingsHeading(again)).toBeVisible({ timeout: 1_000 });
    }).toPass();
  } finally {
    await second.close();
  }
});
