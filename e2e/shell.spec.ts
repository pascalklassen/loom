// Phase 2 journey: every place has a URL. Back and Forward step through place
// and beside-pane changes, and a reload restores the same view.

import type { Page } from "@playwright/test";
import { addProject, expect, test } from "./fixtures.ts";

const heading = (page: Page) => page.getByRole("main").getByRole("heading", { level: 1 });
const beside = (page: Page) => page.getByRole("region", { name: "Beside" });

test("Back, Forward and reload follow places and the beside pane", async ({ window, repo }) => {
  await expect(window).toHaveURL(/\/projects$/);
  await expect(heading(window)).toHaveText("Projects");
  await addProject(window, await repo("loom-reimagined"));

  await window.getByRole("main").getByRole("link", { name: "loom-reimagined" }).click();
  await expect(heading(window)).toHaveText("loom-reimagined");

  await window
    .getByRole("listitem")
    .filter({ hasText: "Build the app shell" })
    .getByRole("link", { name: "Open beside" })
    .click();
  await expect(beside(window)).toContainText("Build the app shell");
  expect(new URL(window.url()).searchParams.get("beside")).toBe("chat:c1");

  // The beside pane stays open across a change of place.
  await window
    .getByRole("navigation", { name: "Places" })
    .getByRole("link", { name: "Settings" })
    .click();
  await expect(heading(window)).toHaveText("Settings");
  await expect(beside(window)).toBeVisible();

  await window.goBack();
  await expect(heading(window)).toHaveText("loom-reimagined");
  await expect(beside(window)).toBeVisible();
  await window.goBack();
  await expect(beside(window)).toBeHidden();
  await expect(heading(window)).toHaveText("loom-reimagined");
  await window.goBack();
  await expect(heading(window)).toHaveText("Projects");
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
  await window.goto(new URL("/projects/loom-reimagined/chats/c2", window.url()).href);
  await expect(heading(window)).toHaveText("Pick a colour theme");
  await window.reload();
  await expect(heading(window)).toHaveText("Pick a colour theme");

  await window.goto(new URL("/projects/loom-reimagined/chats/nope", window.url()).href);
  await expect(heading(window)).toHaveText("Nothing here");
});
