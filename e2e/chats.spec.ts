// Chat journeys, against the fake agent: a Chat streams its answer, a
// reload mid-stream shows all of it, Stop ends the turn, and an edit shows its
// diff on its card.

import type { Page } from "@playwright/test";
import {
  addProject,
  expect,
  openBrowserTab,
  selectProject,
  serverPid,
  sidebar,
  startChat,
  test,
  treeRow,
  waitingCard,
} from "./fixtures.ts";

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

test("a message is answered, the Chat is in the sidebar, and an edit shows its diff", async ({
  window,
  repo,
}) => {
  await addProject(window, await repo("editing"));
  await startChat(window, "editing", "hello loom");
  await expect(transcript(window).getByText("You said: hello loom")).toBeVisible();
  await expect(chatState(window)).toHaveText("Idle");
  // It is listed under its Project; from the Project's page it opens again.
  const listed = treeRow(await sidebar(window), "hello loom");
  await expect(listed).toHaveAttribute("aria-current", "page");
  await selectProject(window, "editing");
  await listed.click();
  await expect(chatState(window)).toHaveText("Idle");

  const composer = window.getByRole("form", { name: "Send a message" });
  await composer.getByRole("textbox", { name: "Message" }).fill("edit the readme");
  await composer.getByRole("textbox", { name: "Message" }).press("Enter");
  const approval = waitingCard(window, "Approval");
  await expect(approval).toContainText("Make this edit?");
  await expect(approval).toContainText("README.md");
  await expect(chatState(window)).toHaveText("Needs you");
  const diff = '[data-code-surface="edit-diff"]';
  await expect(approval.locator(diff)).toContainText("Hello, Loom");
  // The edit's own line in the Transcript folds open to it too.
  await transcript(window)
    .getByRole("button", { name: /edit README\.md/ })
    .click();
  await expect(transcript(window).locator(diff)).toContainText("Hello, Loom");

  await window.getByRole("button", { name: "Stop" }).click();
  await expect(approval).toContainText("No longer waiting");
  await expect(chatState(window)).toHaveText("Idle");
});

test("approving in a browser tab resolves the same card in the desktop window", async ({
  app,
  window,
  repo,
}) => {
  await addProject(window, await repo("answering"));
  await startChat(window, "answering", "approve the write");
  const desktopCard = waitingCard(window, "Approval");
  await expect(desktopCard.getByRole("button", { name: "Allow", exact: true })).toBeVisible();

  const { browser, tab } = await openBrowserTab(app);
  try {
    const { pathname, search } = new URL(window.url());
    await tab.goto(new URL(pathname + search, tab.url()).href);
    const tabCard = waitingCard(tab, "Approval");
    await tabCard.getByRole("button", { name: "Allow", exact: true }).click();

    // The desktop's card resolves without a reload, and offers nothing more to answer.
    await expect(desktopCard.getByRole("status")).toHaveText("Allow. Answered in a browser.");
    await expect(desktopCard.getByRole("button")).toHaveCount(0);
    await expect(transcript(window).getByText("Done.")).toBeVisible();
    await expect(chatState(window)).toHaveText("Idle");

    // A question answered on the desktop resolves the browser's card too.
    const composer = window.getByRole("form", { name: "Send a message" });
    await composer.getByRole("textbox", { name: "Message" }).fill("ask me something");
    await composer.getByRole("textbox", { name: "Message" }).press("Enter");
    const question = waitingCard(window, "Question");
    await question.getByRole("button", { name: "Pear" }).click();
    await question.getByRole("button", { name: "Answer" }).click();
    await expect(transcript(window).getByText("You chose Pear.")).toBeVisible();
    await expect(waitingCard(tab, "Question").getByRole("status")).toHaveText(
      "Pear. Answered on the desktop.",
    );
  } finally {
    await browser.close();
  }
});

test("killing the server mid-Session, then pressing Resume, continues the same conversation", async ({
  app,
  window,
  repo,
}) => {
  await addProject(window, await repo("resuming"));
  await startChat(window, "resuming", "hang on");
  await expect.poll(() => counted(window)).toBeGreaterThanOrEqual(10);

  // SIGKILL: a crash. On POSIX the default SIGTERM is a clean stop.
  process.kill(await serverPid(app), "SIGKILL");
  // Electron starts the server again; the Chat comes back cut off.
  const banner = window.getByRole("status", { name: "Interrupted" });
  await expect(banner).toBeVisible({ timeout: 15_000 });
  await expect(chatState(window)).toHaveText("Interrupted");
  await expect(transcript(window).getByText("Cut off when Loom stopped.")).toBeVisible();
  await expect(transcript(window).getByText("hang on")).toHaveCount(1);

  await banner.getByRole("button", { name: "Resume" }).click();
  await expect(transcript(window).getByText("You said: Continue.")).toBeVisible();
  await expect(banner).toBeHidden();
  await expect(chatState(window)).toHaveText("Idle");
});
