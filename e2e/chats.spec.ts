// Phase 4 journeys, against the fake agent: a Chat streams its answer, a
// reload mid-stream shows all of it, Stop ends the turn, and an edit shows its
// diff on its card.

import type { Page } from "@playwright/test";
import { addProject, expect, startChat, test } from "./fixtures.ts";

const transcript = (page: Page) => page.getByRole("log", { name: "Transcript" });
const chatState = (page: Page) => page.getByRole("main").getByTestId("chat-state");

/** The numbers the fake agent has counted so far, checked to run 1, 2, 3 … */
async function counted(page: Page): Promise<number> {
  const text = (await transcript(page).locator("[data-streaming]").last().textContent()) ?? "";
  const numbers = text.trim().split(/\s+/).filter(Boolean).map(Number);
  expect(numbers).toEqual(numbers.map((_, index) => index + 1));
  return numbers.length;
}

test("a reload mid-stream shows the whole answer, with no gap and no repeat", async ({
  window,
  repo,
}) => {
  await addProject(window, await repo("counting"));
  await startChat(window, "counting", "hang on");
  await expect(chatState(window)).toHaveText("Working");
  await expect.poll(() => counted(window)).toBeGreaterThanOrEqual(30);

  await window.reload();
  await expect(transcript(window).getByText("hang on")).toHaveCount(1);
  const afterReload = await counted(window);
  expect(afterReload).toBeGreaterThanOrEqual(30);
  await expect.poll(() => counted(window)).toBeGreaterThanOrEqual(afterReload + 30);

  await window.getByRole("button", { name: "Stop" }).click();
  await expect(transcript(window).getByText("Stopped.")).toBeVisible();
  await expect(chatState(window)).toHaveText("Idle");
  await counted(window);
});

test("a message is answered, the Chat is listed, and an edit shows its diff", async ({
  window,
  repo,
}) => {
  await addProject(window, await repo("editing"));
  await startChat(window, "editing", "hello loom");
  await expect(transcript(window).getByText("You said: hello loom")).toBeVisible();
  await expect(chatState(window)).toHaveText("Idle");
  await expect(
    window.getByRole("navigation", { name: "Places" }).getByRole("link", { name: "hello loom" }),
  ).toBeVisible();

  const composer = window.getByRole("form", { name: "Send a message" });
  await composer.getByRole("textbox", { name: "Message" }).fill("edit the readme");
  await composer.getByRole("textbox", { name: "Message" }).press("Enter");
  const approval = transcript(window).getByRole("region", { name: "Approval" });
  await expect(approval).toContainText("Edit: README.md");
  await expect(chatState(window)).toHaveText("Needs you");
  const diff = transcript(window).locator('[data-code-surface="edit-diff"]');
  await expect(diff).toContainText("Hello, Loom");

  await window.getByRole("button", { name: "Stop" }).click();
  await expect(approval).toContainText("No longer waiting");
  await expect(chatState(window)).toHaveText("Idle");
});
