// The frame's journeys: every place has a URL. Back and Forward step through
// the places chosen in the sidebar, a reload keeps the place, Loom opens on
// Home, and old addresses lead to the page they meant. A
// Workspace's layout in Code is its own and survives a reload.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { runGit } from "../apps/server/src/git/git-runner.ts";
import {
  addProject,
  backToWorkspace,
  desktopWindow,
  expect,
  launchApp,
  openCode,
  openSettings,
  sidebar,
  startChat,
  startWorkspace,
  stepBack,
  test,
  topBar,
  treeRow,
} from "./fixtures.ts";

/** A page's heading, by its name. */
const heading = (page: Page, name: string) =>
  page.getByRole("main").getByRole("heading", { level: 1, name, exact: true });
/**
 * The last step of the way in the top bar: the place that shows. On the way up
 * to a Project, the link to it counts as current too until its page is there.
 */
const place = (page: Page) =>
  topBar(page)
    .getByRole("navigation", { name: "Breadcrumb" })
    .locator('[aria-current="page"]')
    .last();
const at = (page: Page, path: string) => new URL(path, page.url()).href;

test("Back, Forward and reload follow the places chosen in the sidebar", async ({
  window,
  repo,
}) => {
  await expect(window).toHaveURL((url) => url.pathname === "/");
  await addProject(window, await repo("loom-reimagined"));
  await startWorkspace(window, "loom-reimagined", "Build the sidebar");
  await startWorkspace(window, "loom-reimagined", "Write the docs");
  await expect(place(window)).toHaveText("Write the docs");
  const second = new URL(window.url()).pathname;

  const nav = await sidebar(window);
  await treeRow(nav, "Build the sidebar").click();
  await expect(place(window)).toHaveText("Build the sidebar");
  await expect(heading(window, "Build the sidebar")).toBeVisible();
  const first = new URL(window.url()).pathname;
  expect(first).toMatch(/\/workspaces\/[0-9a-f-]{36}$/);
  expect(first).not.toBe(second);
  // Above a Workspace, the way leads back to its Project.
  await expect(topBar(window).getByRole("navigation").getByRole("link")).toHaveText(
    "loom-reimagined",
  );

  await treeRow(nav, "loom-reimagined").click();
  await expect(place(window)).toHaveText("loom-reimagined");
  await expect(heading(window, "loom-reimagined")).toBeVisible();
  const project = new URL(window.url()).pathname;
  expect(project).toMatch(/^\/projects\/[^/]+$/);

  await stepBack(window);
  await expect(window).toHaveURL((url) => url.pathname === first);
  await expect(place(window)).toHaveText("Build the sidebar");
  await stepBack(window);
  await expect(window).toHaveURL((url) => url.pathname === second);
  await expect(place(window)).toHaveText("Write the docs");
  await expect(heading(window, "Write the docs")).toBeVisible();
  const forward = window.getByRole("button", { name: "Forward", exact: true });
  await forward.click();
  await expect(place(window)).toHaveText("Build the sidebar");
  await forward.click();
  await expect(window).toHaveURL((url) => url.pathname === project);
  await expect(place(window)).toHaveText("loom-reimagined");
  await expect(forward).toBeDisabled();

  await window.reload();
  await expect(window).toHaveURL((url) => url.pathname === project);
  await expect(place(window)).toHaveText("loom-reimagined");
  await expect(heading(window, "loom-reimagined")).toBeVisible();
  await stepBack(window);
  await window.reload();
  await expect(place(window)).toHaveText("Build the sidebar");
  await expect(heading(window, "Build the sidebar")).toBeVisible();
  // After a reload Loom still knows that there is a page ahead.
  await forward.click();
  await expect(place(window)).toHaveText("loom-reimagined");
  await expect(forward).toBeDisabled();
});

test("Loom opens on Home with what the person had open, and the sidebar as they left it", async ({
  userData,
  repo,
}) => {
  const first = await launchApp(userData);
  const window = await desktopWindow(first);
  await addProject(window, await repo("older"));
  await addProject(window, await repo("newer"));
  await startWorkspace(window, "newer", "Pick up here");
  await expect(heading(window, "Pick up here")).toBeVisible();
  // One that Loom is still making when it closes couldn't start, and leaves the sidebar.
  await expect(window.getByRole("main").getByTestId("workspace-state")).toHaveText("Idle");
  await window.getByRole("button", { name: "Hide the sidebar" }).click();
  await expect(window.getByRole("navigation", { name: "Sidebar" })).toHaveCount(0);
  await first.close();

  const second = await launchApp(userData);
  try {
    const again = await desktopWindow(second);
    await expect(place(again)).toHaveText("Home");
    await expect(again.getByRole("navigation", { name: "Sidebar" })).toHaveCount(0);
    // The card of what was opened last is the first.
    const recent = again.getByRole("main").getByRole("list", { name: "Recent" });
    await recent.getByRole("link").first().click();
    await expect(heading(again, "Pick up here")).toBeVisible();
    await again.getByRole("button", { name: /^Show the sidebar/ }).click();
    await expect(treeRow(await sidebar(again), "Pick up here")).toHaveAttribute(
      "aria-current",
      "page",
    );
  } finally {
    await second.close();
  }
});

test("Settings is a page with Doctor in it, and their old addresses open them", async ({
  window,
}) => {
  await openSettings(window);
  await expect(window).toHaveURL((url) => url.pathname === "/settings");
  await window.reload();
  await expect(heading(window, "Settings")).toBeVisible();

  await window.goto(at(window, "/?tab=settings"));
  await expect(heading(window, "Settings")).toBeVisible();
  await expect(window).toHaveURL((url) => url.pathname + url.search === "/settings");
  // Doctor was a tab, then a page: both lead to its section, scrolled to.
  const doctor = window.getByRole("heading", { level: 2, name: "Doctor" });
  for (const old of ["/?tab=doctor", "/doctor"]) {
    await window.goto(at(window, old));
    await expect(window).toHaveURL((url) => url.pathname + url.hash === "/settings#doctor");
    await expect(doctor).toBeInViewport();
  }
  // The Projects' page was where Loom opened; Home is.
  await window.goto(at(window, "/projects"));
  await expect(heading(window, "What is your first Project called?")).toBeVisible();
});

test("a Workspace's layout is its own, and survives a reload", async ({ window, repo }) => {
  const path = await repo("layout");
  writeFileSync(join(path, "README.md"), "# Layout\n");
  writeFileSync(join(path, "notes.md"), "# Notes\n");
  await runGit(["add", "."], { cwd: path, kind: "write" });
  await runGit(
    ["-c", "user.name=Loom Test", "-c", "user.email=test@loom.invalid", "commit", "-m", "Sample"],
    { cwd: path, kind: "write" },
  );
  await addProject(window, path);
  await startWorkspace(window, "layout", "Keep my tabs");
  const workspace = new URL(window.url()).pathname;
  const workspaceId = workspace.split("/").at(-1)!;
  const tab = window.getByRole("tab", { name: "notes.md", exact: true });

  // The first time, the code opens on the README.
  const readme = window.getByRole("tab", { name: "README.md", exact: true });
  await openCode(window, "Files");
  await expect(readme).toHaveAttribute("aria-selected", "true");
  await window.getByRole("treeitem", { name: "notes.md", exact: true }).dblclick();
  await expect(tab).toHaveCount(1);
  // The server keeps the layout once it has held still a moment.
  const stored = () =>
    window.evaluate<string>(
      `fetch("/rpc/layout/get", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: ${JSON.stringify(JSON.stringify({ json: { checkout: { workspaceId } } }))},
      }).then((response) => response.json()).then((body) => JSON.stringify(body.json))`,
    );
  await expect.poll(stored).toContain("notes.md");

  // The Project's main checkout has a layout of its own, without the tab.
  await treeRow(await sidebar(window), "layout").click();
  await openCode(window, "Files");
  await expect(readme).toHaveAttribute("aria-selected", "true");
  await expect(tab).toHaveCount(0);

  // Loaded afresh at an address that names no tab, its stored layout brings the file back.
  await window.goto(at(window, `${workspace}/code`));
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await expect(window).toHaveURL((url) => url.searchParams.has("tab"));
  await backToWorkspace(window);
  await expect(window).toHaveURL((url) => url.pathname + url.search === workspace);
});

test("a chat's URL survives a reload, an old link opens it, and an unknown one says so", async ({
  window,
  repo,
}) => {
  await addProject(window, await repo("loom-reimagined"));
  await startChat(window, "loom-reimagined", "Pick a color theme");
  await expect(heading(window, "Pick a color theme")).toBeVisible();
  await window.reload();
  await expect(heading(window, "Pick a color theme")).toBeVisible();

  // An older Loom's link, such as a push notification's, lands on the chat's page.
  const { pathname } = new URL(window.url());
  const [project, chat] = pathname.split("/chats/") as [string, string];
  await window.goto(at(window, `${project}?thread=${chat}`));
  await expect(heading(window, "Pick a color theme")).toBeVisible();
  await expect(window).toHaveURL((url) => url.pathname + url.search === pathname);

  await window.goto(at(window, `${project}/chats/00000000-0000-4000-8000-000000000000`));
  await expect(window.getByText("That chat isn't in this Project.")).toBeVisible();
  await window.goto(at(window, "/projects/nope/chats/nope"));
  await expect(heading(window, "Nothing here")).toBeVisible();
  await expect(window.getByRole("link", { name: "Go to Home" })).toBeVisible();
});
