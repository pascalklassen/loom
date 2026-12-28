// Search (Mod+K) reaches every place, what Pages and chats say, the checkout's
// files and the workbench's commands; shortcut chips are spelled for the
// platform; Relay's keys move tabs and groups.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import {
  addProject,
  expect,
  openCode,
  rightSidebar,
  selectProject,
  sidebar,
  startChat,
  test,
  topBar,
} from "./fixtures.ts";

const mod = process.platform === "darwin" ? "Meta" : "Control";
/** The last step of the way in the top bar: the place that shows. */
const place = (page: Page) =>
  topBar(page).getByRole("navigation", { name: "Breadcrumb" }).locator('[aria-current="page"]');
/** A page's heading, by its name. */
const heading = (page: Page, name: string) =>
  page.getByRole("main").getByRole("heading", { level: 1, name, exact: true });
const palette = (page: Page) => page.getByRole("dialog", { name: "Search", exact: true });
/** A line of the palette, by what it is called. */
const line = (page: Page, title: string) =>
  palette(page)
    .getByRole("option")
    .filter({ hasText: new RegExp(`^${title}`) })
    .first();
/** A group of the workbench, named by its shown tab. */
const group = (page: Page, name: string) =>
  page.getByRole("main").getByRole("region", { name, exact: true });

/** Loom is up and the window has keyboard focus (Windows may activate it late). */
async function ready(page: Page) {
  await sidebar(page);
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
  for (const title of [
    "Code",
    "Home",
    "Inbox",
    "Project settings",
    "Say hello",
    "Settings",
    "sample-repo",
  ]) {
    await openPalette(window);
    await window.keyboard.type(title);
    await line(window, title).click();
    await expect(palette(window)).toBeHidden();
    await expect(place(window)).toHaveText(title);
    // Its title is the last step of the way in its top bar, and it has a URL that survives a reload.
    await window.reload();
    await expect(place(window)).toHaveText(title);
    await expect.poll(() => window.evaluate("document.hasFocus()")).toBe(true);
  }
});

test("chips are spelled for the platform, and shortcuts work anywhere", async ({
  window,
  repo,
}) => {
  await ready(window);
  // A checkout's keys are listed at its code.
  await addProject(window, await repo("sample-repo"));
  await selectProject(window, "sample-repo");
  await openCode(window, "Files");
  await openPalette(window);
  await window.keyboard.type("settings");
  await expect(line(window, "Settings")).toContainText(
    process.platform === "darwin" ? "⌘," : "Ctrl+,",
  );
  await palette(window).getByRole("combobox").fill("show the files");
  await expect(line(window, "Show the files")).toContainText(
    process.platform === "darwin" ? "⌥E" : "Alt+E",
  );

  // The palette's input is a text field; a Mod chord still reaches the router.
  await window.keyboard.press(`${mod}+K`);
  await expect(palette(window)).toBeHidden();

  await window.keyboard.press(`${mod}+Comma`);
  await expect(heading(window, "Settings")).toBeVisible();

  await openPalette(window);
  await window.keyboard.type("dark appearance");
  await window.keyboard.press("Enter");
  await expect(window.locator("html")).toHaveClass(/\bdark\b/);
});

test("the palette finds the checkout's files and runs workbench commands; Relay's keys dock", async ({
  window,
  repo,
}) => {
  const path = await repo("sample-repo");
  writeFileSync(join(path, "notes.md"), "# Notes\n");
  writeFileSync(join(path, "todo.txt"), "Ship it.\n");
  await ready(window);
  await addProject(window, path);
  await selectProject(window, "sample-repo");
  await openCode(window, "Files");

  await openPalette(window);
  await window.keyboard.type("todo");
  await line(window, "todo.txt").click();
  await expect(window.getByRole("tab", { name: "todo.txt" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await openPalette(window);
  await window.keyboard.type("notes");
  await line(window, "notes.md").click();
  await expect(window.getByRole("tab", { name: "notes.md" })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  // Alt \ splits the tab off to the right; Shift Alt , joins it back; Alt [ and ] cycle.
  await window.keyboard.press("Alt+Backslash");
  await expect(group(window, "notes.md").getByRole("tab")).toHaveCount(1);
  await expect(group(window, "todo.txt").getByRole("tab")).toHaveCount(1);
  await window.keyboard.press("Alt+Shift+Comma");
  await expect(group(window, "notes.md").getByRole("tab")).toHaveCount(2);
  await window.keyboard.press("Alt+BracketLeft");
  await expect(window.getByRole("tab", { name: "todo.txt" })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  // Beside another group, Alt F focuses this one and Esc leaves focus; Alt W closes the tab.
  await window.keyboard.press("Alt+Backslash");
  const beside = group(window, "notes.md");
  await expect(beside).toBeVisible();
  await window.keyboard.press("Alt+F");
  await expect(beside).toBeHidden();
  await window.keyboard.press("Escape");
  await expect(beside).toBeVisible();
  await window.keyboard.press("Alt+W");
  await expect(window.getByRole("tab", { name: "todo.txt" })).toHaveCount(0);

  // A command chosen in the palette runs: the right sidebar makes room for the code.
  await openPalette(window);
  await window.keyboard.type("Show or hide the right");
  await window.keyboard.press("Enter");
  await expect(rightSidebar(window)).toHaveCount(0);
});
