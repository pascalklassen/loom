// Phase 2 journey: every place has a URL. Back and Forward step through place
// and beside-pane changes, and a reload restores the same view.

import type { Page } from "@playwright/test";
import { addProject, expect, startChat, test } from "./fixtures.ts";

const heading = (page: Page) => page.getByRole("main").getByRole("heading", { level: 1 });
const beside = (page: Page) => page.getByRole("region", { name: "Beside" });
const sidebarLink = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Places" }).getByRole("link", { name, exact: true });

test("Back, Forward and reload follow places and the beside pane", async ({ window, repo }) => {
  await expect(window).toHaveURL(/\/projects$/);
  await expect(heading(window)).toHaveText("Projects");
  await addProject(window, await repo("loom-reimagined"));
  await startChat(window, "loom-reimagined", "Build the app shell");
  await expect(heading(window)).toHaveText("Build the app shell");

  await sidebarLink(window, "loom-reimagined").click();
  await expect(heading(window)).toHaveText("loom-reimagined");
  await window
    .getByRole("list", { name: "Chats" })
    .getByRole("listitem")
    .filter({ hasText: "Build the app shell" })
    .getByRole("link", { name: "Open beside" })
    .click();
  await expect(beside(window)).toContainText("Build the app shell");
  expect(new URL(window.url()).searchParams.get("beside")).toMatch(/^chat:[0-9a-f-]{36}$/);

  // The beside pane stays open across a change of place.
  await sidebarLink(window, "Settings").click();
  await expect(heading(window)).toHaveText("Settings");
  await expect(beside(window)).toBeVisible();

  await window.goBack();
  await expect(heading(window)).toHaveText("loom-reimagined");
  await expect(beside(window)).toBeVisible();
  await window.goBack();
  await expect(beside(window)).toBeHidden();
  await expect(heading(window)).toHaveText("loom-reimagined");
  await window.goBack();
  await expect(heading(window)).toHaveText("Build the app shell");
  await window.goForward();
  await window.goForward();
  await expect(heading(window)).toHaveText("loom-reimagined");
  await expect(beside(window)).toBeVisible();

  await window.reload();
  await expect(heading(window)).toHaveText("loom-reimagined");
  await expect(beside(window)).toContainText("Build the app shell");

  await beside(window).getByRole("link", { name: "Close" }).click();
  await expect(beside(window)).toBeHidden();
  await window.goBack();
  await expect(beside(window)).toBeVisible();
});

test("a Chat's URL survives a reload, and an unknown one says so", async ({ window, repo }) => {
  await expect(heading(window)).toHaveText("Projects");
  await addProject(window, await repo("loom-reimagined"));
  await startChat(window, "loom-reimagined", "Pick a colour theme");
  await expect(heading(window)).toHaveText("Pick a colour theme");
  await window.reload();
  await expect(heading(window)).toHaveText("Pick a colour theme");

  const unknown = "/projects/loom-reimagined/chats/00000000-0000-4000-8000-000000000000";
  await window.goto(new URL(unknown, window.url()).href);
  await expect(heading(window)).toHaveText("Nothing here");
  await window.goto(new URL("/projects/loom-reimagined/chats/nope", window.url()).href);
  await expect(heading(window)).toHaveText("Nothing here");
});
