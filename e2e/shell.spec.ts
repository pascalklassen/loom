// The workbench's journeys (ticket #13): every place has a URL. Back and
// Forward step through the Projects and Workspaces chosen in the tree, a
// reload keeps the place, Settings and the Doctor open as single tabs, and a
// Workspace's layout is its own and survives a reload.

import type { Page } from "@playwright/test";
import {
  addProject,
  expect,
  projectLink,
  rightRail,
  startChat,
  startWorkspace,
  test,
  workspaceTree,
} from "./fixtures.ts";

/** A page heading in the main area, by its name: the workbench may hold several. */
const heading = (page: Page, name: string) =>
  page.getByRole("main").getByRole("heading", { level: 1, name, exact: true });
/** The breadcrumb's last step: the place the workbench shows. */
const place = (page: Page) =>
  page.getByRole("navigation", { name: "Breadcrumb" }).locator('[aria-current="page"]');
const topBar = (page: Page) => page.getByRole("banner");
const tabs = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });

test("Back, Forward and reload follow the places chosen in the tree", async ({ window, repo }) => {
  await expect(window).toHaveURL((url) => url.pathname === "/");
  await addProject(window, await repo("loom-reimagined"));
  await startWorkspace(window, "loom-reimagined", "Build the workbench");
  await startWorkspace(window, "loom-reimagined", "Write the docs");
  await expect(place(window)).toHaveText("Write the docs");
  const second = new URL(window.url()).pathname;

  const tree = await workspaceTree(window);
  await tree.getByRole("link", { name: "Build the workbench" }).click();
  await expect(place(window)).toHaveText("Build the workbench");
  await expect(heading(window, "Build the workbench")).toBeVisible();
  const first = new URL(window.url()).pathname;
  expect(first).toMatch(/\/workspaces\/[0-9a-f-]{36}$/);
  expect(first).not.toBe(second);
  // Above a Workspace, the breadcrumb leads back to its Project.
  await expect(window.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link")).toHaveText(
    "loom-reimagined",
  );

  await projectLink(tree, "loom-reimagined").click();
  await expect(place(window)).toHaveText("loom-reimagined");
  await expect(heading(window, "loom-reimagined")).toBeVisible();
  const project = new URL(window.url()).pathname;
  expect(project).toMatch(/^\/projects\/[^/]+$/);

  await topBar(window).getByRole("button", { name: "Back" }).click();
  await expect(window).toHaveURL((url) => url.pathname === first);
  await expect(place(window)).toHaveText("Build the workbench");
  await window.goBack();
  await expect(window).toHaveURL((url) => url.pathname === second);
  await expect(place(window)).toHaveText("Write the docs");
  await expect(heading(window, "Write the docs")).toBeVisible();
  await topBar(window).getByRole("button", { name: "Forward" }).click();
  await expect(place(window)).toHaveText("Build the workbench");
  await window.goForward();
  await expect(window).toHaveURL((url) => url.pathname === project);
  await expect(place(window)).toHaveText("loom-reimagined");

  await window.reload();
  await expect(window).toHaveURL((url) => url.pathname === project);
  await expect(place(window)).toHaveText("loom-reimagined");
  await expect(heading(window, "loom-reimagined")).toBeVisible();
  await window.goBack();
  await window.reload();
  await expect(place(window)).toHaveText("Build the workbench");
  await expect(heading(window, "Build the workbench")).toBeVisible();
});

test("Settings opens as a single tab, and opening it again adds no second", async ({ window }) => {
  await workspaceTree(window);
  await rightRail(window).getByRole("button", { name: "Settings", exact: true }).click();
  await expect(window).toHaveURL((url) => url.searchParams.get("tab") === "settings");
  await expect(heading(window, "Settings")).toBeVisible();
  await expect(tabs(window, "Settings")).toHaveCount(1);

  await rightRail(window).getByRole("button", { name: "Doctor", exact: true }).click();
  await expect(window).toHaveURL((url) => url.searchParams.get("tab") === "doctor");
  await expect(heading(window, "Doctor")).toBeVisible();
  await expect(tabs(window, "Doctor")).toHaveCount(1);

  // Opening Settings again goes back to its tab.
  await rightRail(window).getByRole("button", { name: "Settings", exact: true }).click();
  await expect(window).toHaveURL((url) => url.searchParams.get("tab") === "settings");
  await expect(heading(window, "Settings")).toBeVisible();
  await expect(tabs(window, "Settings")).toHaveCount(1);
  await expect(tabs(window, "Doctor")).toHaveCount(1);

  await window.reload();
  await expect(heading(window, "Settings")).toBeVisible();
  await expect(tabs(window, "Settings")).toHaveCount(1);

  // The old address opens the same tab.
  await window.goto(new URL("/settings", window.url()).href);
  await expect(window).toHaveURL(
    (url) => url.pathname === "/" && url.searchParams.get("tab") === "settings",
  );
  await expect(heading(window, "Settings")).toBeVisible();
  await expect(tabs(window, "Settings")).toHaveCount(1);
});

test("a Workspace's layout is its own, and survives a reload", async ({ window, repo }) => {
  await addProject(window, await repo("layout"));
  await startWorkspace(window, "layout", "Keep my tabs");
  const workspace = new URL(window.url()).pathname;
  const workspaceId = workspace.split("/").at(-1)!;

  await rightRail(window).getByRole("button", { name: "Doctor", exact: true }).click();
  await expect(tabs(window, "Doctor")).toHaveCount(1);
  // The server keeps the layout once it has held still a moment.
  const stored = () =>
    window.evaluate<string>(
      `fetch("/rpc/layout/get", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: ${JSON.stringify(JSON.stringify({ json: { workspaceId } }))},
      }).then((response) => response.json()).then((body) => JSON.stringify(body.json))`,
    );
  await expect.poll(stored).toContain('"doctor"');

  // The Project's main checkout has a layout of its own, without the tab.
  await projectLink(await workspaceTree(window), "layout").click();
  await expect(heading(window, "layout")).toBeVisible();
  await expect(tabs(window, "Doctor")).toHaveCount(0);

  // Loaded afresh at an address that names no tab, its stored layout brings the Doctor back.
  await window.goto(new URL(workspace, window.url()).href);
  await expect(tabs(window, "Doctor")).toHaveCount(1);
  await expect(heading(window, "Doctor")).toBeVisible();
  await expect(window).toHaveURL((url) => url.searchParams.get("tab") === "doctor");
});

test("a thread's URL survives a reload, an old Chat link opens it, and an unknown one says so", async ({
  window,
  repo,
}) => {
  await addProject(window, await repo("loom-reimagined"));
  await startChat(window, "loom-reimagined", "Pick a colour theme");
  await expect(heading(window, "Pick a colour theme")).toBeVisible();
  await window.reload();
  await expect(heading(window, "Pick a colour theme")).toBeVisible();

  // A link from before threads, such as a push notification's, lands in the thread.
  const thread = new URL(window.url()).searchParams.get("thread");
  await window.goto(new URL(`/projects/loom-reimagined/chats/${thread}`, window.url()).href);
  await expect(heading(window, "Pick a colour theme")).toBeVisible();
  await expect(window).toHaveURL((url) => url.searchParams.get("thread") === thread);

  const unknown = "/projects/loom-reimagined/chats/00000000-0000-4000-8000-000000000000";
  await window.goto(new URL(unknown, window.url()).href);
  await expect(window.getByText("That thread isn't in this Project.")).toBeVisible();
  await expect(place(window)).toHaveText("loom-reimagined");
  await window.goto(new URL("/projects/nope/chats/nope", window.url()).href);
  await expect(heading(window, "Nothing here")).toBeVisible();
  await expect(window.getByRole("link", { name: "Go to the workbench" })).toBeVisible();
});
