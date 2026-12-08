// Phase 2 journey: Mod+K reaches every place, and shortcut chips are spelled
// for the platform.

import type { Page } from "@playwright/test";
import { addProject, expect, startChat, test } from "./fixtures.ts";

const mod = process.platform === "darwin" ? "Meta" : "Control";
const heading = (page: Page) => page.getByRole("main").getByRole("heading", { level: 1 });
const palette = (page: Page) => page.getByRole("dialog", { name: "Search places and actions" });

/** The Projects page is up and the window has keyboard focus (Windows may activate it late). */
async function ready(page: Page) {
  await expect(heading(page)).toHaveText("Projects");
  await expect.poll(() => page.evaluate("document.hasFocus()")).toBe(true);
}

async function openPalette(page: Page) {
  await page.keyboard.press(`${mod}+K`);
  await expect(palette(page)).toBeVisible();
}

test("every place in the palette opens that place, and survives a reload", async ({
  window,
  repo,
}) => {
  await ready(window);
  await addProject(window, await repo("sample-repo"));
  await startChat(window, "sample-repo", "Say hello");
  await openPalette(window);
  const options = palette(window).getByRole("option");
  // Places come first, and each one's title is its page's heading.
  const titles: string[] = [];
  for (const option of await options.all()) {
    if ((await option.getAttribute("data-value"))?.startsWith("view.")) break;
    if ((await option.getAttribute("data-value"))?.startsWith("theme.")) break;
    titles.push(await option.locator("span").first().innerText());
  }
  // Needs you, Projects, the Project, its Chat, the Doctor, Settings and two
  // diagnostics.
  expect(titles).toHaveLength(8);
  await window.keyboard.press("Escape");

  for (const title of titles) {
    await openPalette(window);
    await palette(window).getByRole("option").filter({ hasText: title }).first().click();
    await expect(palette(window)).toBeHidden();
    await expect(heading(window)).toHaveText(title);
    // Every place has a URL that survives a reload.
    await window.reload();
    await expect(heading(window)).toHaveText(title);
    await expect.poll(() => window.evaluate("document.hasFocus()")).toBe(true);
  }
});

test("chips are spelled for the platform, and shortcuts work anywhere", async ({ window }) => {
  await ready(window);
  await openPalette(window);
  const settings = palette(window).getByRole("option").filter({ hasText: "Settings" });
  await expect(settings).toContainText(process.platform === "darwin" ? "⌘," : "Ctrl+,");

  // The palette's input is a text field; a Mod chord still reaches the router.
  await window.keyboard.press(`${mod}+K`);
  await expect(palette(window)).toBeHidden();

  await window.keyboard.press(`${mod}+Comma`);
  await expect(heading(window)).toHaveText("Settings");

  await openPalette(window);
  await window.keyboard.type("soft dark");
  await window.keyboard.press("Enter");
  await expect(window.locator("html")).toHaveClass(/\bdark\b/);
});
