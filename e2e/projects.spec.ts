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
  projectLink,
  rightRail,
  test,
  workspaceTree,
} from "./fixtures.ts";

const projectList = (page: Page) => page.getByRole("list", { name: "Projects" });
const addForm = (page: Page) => page.getByRole("form", { name: "Add a Project" });
const tree = (page: Page) => page.getByRole("navigation", { name: "Workspaces" });

/** The Settings tab, where Projects are listed with their folders, reordered and removed. */
async function manageProjects(page: Page) {
  await rightRail(page).getByRole("button", { name: "Settings", exact: true }).click();
  await expect(
    page.getByRole("main").getByRole("heading", { level: 1, name: "Settings" }),
  ).toBeVisible();
}

test("a folder outside a repository is refused; a repository is listed", async ({
  window,
  repo,
}) => {
  const path = await repo("sample-repo");
  await tree(window).getByRole("button", { name: "Add a Project" }).first().click();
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
  // Settings lists it, with its base branch.
  await manageProjects(window);
  await expect(projectList(window).getByRole("listitem")).toHaveCount(1);
  await expect(projectList(window)).toContainText("sample-repo");
  await expect(projectList(window)).toContainText("main");
  // The workspace tree lists it too.
  await expect(projectLink(await workspaceTree(window), "sample-repo")).toBeVisible();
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
    await expect(tree(tab).getByText("No Projects yet.")).toBeVisible();

    // The desktop picks the folder through its folderPicker capability.
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
    }, fromDesktop);
    await tree(window).getByRole("button", { name: "Add a Project" }).first().click();
    await addForm(window).getByRole("button", { name: "Choose folder…" }).click();
    await expect(projectLink(tree(tab), "from-desktop")).toBeVisible();
    // A browser has no picker; it types the path.
    await tree(tab).getByRole("button", { name: "Add a Project" }).first().click();
    await expect(addForm(tab)).toBeVisible();
    await expect(addForm(tab).getByRole("button", { name: "Choose folder…" })).toHaveCount(0);
    await tab.keyboard.press("Escape");

    await addProject(tab, fromBrowser);
    await expect(projectLink(tree(window), "from-browser")).toBeVisible();

    await manageProjects(tab);
    await projectList(tab).getByRole("button", { name: "Remove from-desktop" }).click();
    await expect(projectLink(tree(window), "from-desktop")).toHaveCount(0);
    await expect(projectLink(tree(window), "from-browser")).toBeVisible();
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
    await expect(projectLink(await workspaceTree(window), "kept")).toBeVisible();
  } finally {
    await second.close();
  }
});
