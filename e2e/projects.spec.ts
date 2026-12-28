// Project journeys: Projects are real git repositories, stay live in every
// client, and survive a restart.

import { dirname } from "node:path";
import type { Page } from "@playwright/test";
import {
  addProject,
  desktopWindow,
  expect,
  launchApp,
  openBrowserTab,
  pickInRow,
  selectProject,
  sidebar,
  test,
  treeRow,
} from "./fixtures.ts";

const addForm = (page: Page) => page.getByRole("form", { name: "Add a Project" });
const nav = (page: Page) => page.getByRole("navigation", { name: "Sidebar" });

test("a folder outside a repository is refused; a repository is listed", async ({
  window,
  repo,
}) => {
  const path = await repo("sample-repo");
  await nav(window).getByRole("button", { name: "Add a Project" }).click();
  await addForm(window).getByRole("textbox").fill(`${path}-not-here`);
  await addForm(window).getByRole("button", { name: "Add" }).click();
  await expect(addForm(window).getByRole("alert")).toHaveText(/There's no folder at/);

  // The parent of a repository is a folder, but not in a repository.
  await addForm(window).getByRole("textbox").fill(dirname(path));
  await addForm(window).getByRole("button", { name: "Add" }).click();
  await expect(addForm(window).getByRole("alert")).toHaveText(/isn't inside a git repository/);

  await addForm(window).getByRole("textbox").fill(path);
  await addForm(window).getByRole("button", { name: "Add" }).click();
  await expect(window.getByText("Added sample-repo")).toBeVisible();
  await expect(addForm(window)).toBeHidden();
  // The sidebar lists it; its page has its folder and base branch.
  await selectProject(window, "sample-repo");
  await expect(window.getByRole("main").getByRole("definition")).toHaveText([path, "main"]);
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
    await expect(nav(tab).getByText("No Projects yet.")).toBeVisible();

    // The desktop picks the folder through its folderPicker capability.
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
    }, fromDesktop);
    await nav(window).getByRole("button", { name: "Add a Project" }).click();
    await addForm(window).getByRole("button", { name: "Choose folder…" }).click();
    await expect(treeRow(nav(tab), "from-desktop")).toBeVisible();
    // A browser has no picker; it types the path.
    await nav(tab).getByRole("button", { name: "Add a Project" }).click();
    await expect(addForm(tab)).toBeVisible();
    await expect(addForm(tab).getByRole("button", { name: "Choose folder…" })).toHaveCount(0);
    await tab.keyboard.press("Escape");

    await addProject(tab, fromBrowser);
    await expect(treeRow(nav(window), "from-browser")).toBeVisible();

    await pickInRow(tab, "from-desktop", "Remove Project");
    await expect(treeRow(nav(window), "from-desktop")).toHaveCount(0);
    await expect(treeRow(nav(window), "from-browser")).toBeVisible();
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
    await expect(treeRow(await sidebar(window), "kept")).toBeVisible();
  } finally {
    await second.close();
  }
});
