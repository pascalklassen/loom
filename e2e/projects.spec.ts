// Phase 3 journeys: Projects are real git repositories, stay live in every
// client, and survive a restart.

import { dirname } from "node:path";
import type { Page } from "@playwright/test";
import { addProject, desktopWindow, expect, launchApp, openBrowserTab, test } from "./fixtures.ts";

const projectList = (page: Page) => page.getByRole("list", { name: "Projects" });
const addForm = (page: Page) => page.getByRole("form", { name: "Add a Project" });

test("a folder outside a repository is refused; a repository is listed", async ({
  window,
  repo,
}) => {
  const path = await repo("sample-repo");
  await addForm(window).getByRole("textbox").fill(`${path}-not-here`);
  await addForm(window).getByRole("button", { name: "Add" }).click();
  await expect(addForm(window).getByRole("alert")).toHaveText(/There's no folder at/);

  // The parent of a repository is a folder, but not in a repository.
  await addForm(window).getByRole("textbox").fill(dirname(path));
  await addForm(window).getByRole("button", { name: "Add" }).click();
  await expect(addForm(window).getByRole("alert")).toHaveText(/isn't inside a git repository/);

  await addProject(window, path);
  await expect(projectList(window).getByRole("listitem")).toHaveCount(1);
  await expect(projectList(window)).toContainText("sample-repo");
  await expect(projectList(window)).toContainText("main");
  await expect(addForm(window).getByRole("alert")).toBeHidden();
});

test("a Project added in either client appears in the other without a reload", async ({
  app,
  window,
  repo,
}) => {
  const fromDesktop = await repo("from-desktop");
  const fromBrowser = await repo("from-browser");
  const { browser, tab } = await openBrowserTab(app);
  try {
    await expect(tab.getByText("No Projects yet.")).toBeVisible();

    // The desktop picks the folder through its folderPicker capability.
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
    }, fromDesktop);
    await addForm(window).getByRole("button", { name: "Choose folder…" }).click();
    await expect(projectList(tab)).toContainText("from-desktop");
    // A browser has no picker; it types the path.
    await expect(addForm(tab).getByRole("button", { name: "Choose folder…" })).toHaveCount(0);

    await addProject(tab, fromBrowser);
    await expect(projectList(window)).toContainText("from-browser");

    await projectList(tab).getByRole("button", { name: "Remove from-desktop" }).click();
    await expect(projectList(window)).not.toContainText("from-desktop");
    await expect(
      window
        .getByRole("navigation", { name: "Places" })
        .getByRole("link", { name: "from-browser" }),
    ).toBeVisible();
  } finally {
    await browser.close();
  }
});

test("Projects survive a restart", async ({ userData, repo }) => {
  const path = await repo("kept");
  const first = await launchApp(userData);
  await addProject(await desktopWindow(first), path);
  await first.close();

  const second = await launchApp(userData);
  try {
    const window = await desktopWindow(second);
    await expect(projectList(window)).toContainText("kept");
  } finally {
    await second.close();
  }
});
