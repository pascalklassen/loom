// Phase 3 journeys: settings live on the server, so a change in one client
// shows in the other, and everything survives a restart.

import type { Page } from "@playwright/test";
import { addProject, desktopWindow, expect, launchApp, openBrowserTab, test } from "./fixtures.ts";

const mod = process.platform === "darwin" ? "Meta" : "Control";
const heading = (page: Page) => page.getByRole("main").getByRole("heading", { level: 1 });
const themeButton = (page: Page, name: string) =>
  page.getByRole("group", { name: "Theme" }).getByRole("button", { name });
const html = (page: Page) => page.locator("html");
const sidebarProjects = (page: Page) =>
  page.getByRole("navigation", { name: "Places" }).getByRole("link", { name: /^(older|newer)$/ });

async function openSettings(page: Page) {
  await page
    .getByRole("navigation", { name: "Places" })
    .getByRole("link", { name: "Settings" })
    .click();
  await expect(heading(page)).toHaveText("Settings");
}

test("changing the theme in one client changes it in the other", async ({ app, window }) => {
  const { browser, tab } = await openBrowserTab(app);
  try {
    await openSettings(window);
    await themeButton(window, "Soft dark").click();
    await expect(html(tab)).toHaveClass(/\bdark\b/);
    await expect(html(window)).toHaveClass(/\bdark\b/);

    await openSettings(tab);
    await expect(themeButton(tab, "Soft dark")).toHaveAttribute("aria-pressed", "true");
    await themeButton(tab, "Light").click();
    await expect(html(window)).toHaveClass(/\blight\b/);
    await expect(themeButton(window, "Light")).toHaveAttribute("aria-pressed", "true");
  } finally {
    await browser.close();
  }
});

test("the theme, a shortcut and the Project order survive a restart", async ({
  userData,
  repo,
}) => {
  const first = await launchApp(userData);
  const window = await desktopWindow(first);
  await addProject(window, await repo("older"));
  await addProject(window, await repo("newer"));
  await window.getByRole("button", { name: "Move newer up" }).click();
  await expect(sidebarProjects(window)).toHaveText(["newer", "older"]);

  await openSettings(window);
  await themeButton(window, "Soft dark").click();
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
    await expect(sidebarProjects(again)).toHaveText(["newer", "older"]);
    await expect.poll(() => again.evaluate("document.hasFocus()")).toBe(true);
    await again.keyboard.press(`${mod}+Shift+S`);
    await expect(heading(again)).toHaveText("Settings");
  } finally {
    await second.close();
  }
});
