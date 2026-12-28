// Doctor journey: the first run points at Doctor,
// which starts with "Before you start" and shows each check passing or failing
// with a fix.

import { expect, openSettings, test } from "./fixtures.ts";

const checkIds = [
  "claude",
  "claude-sign-in",
  "gh",
  "git",
  "long-paths",
  "worktree-root",
  "defender",
  "path",
  "remote-access",
];

test("the first run opens the Doctor's checks, until the person is done with them", async ({
  window,
}) => {
  // The start page points at the checks.
  const main = window.getByRole("main");
  const beforeYouStart = main.getByRole("link", { name: "Before you start: check this machine" });
  await beforeYouStart.click();
  await expect(main.getByRole("heading", { level: 1, name: "Doctor" })).toBeVisible();
  const firstRun = main.getByRole("region", { name: "Before you start" });
  await expect(firstRun).toBeVisible();

  const rows = main.getByRole("list", { name: "Checks" }).getByRole("listitem");
  await expect(rows).toHaveCount(checkIds.length, { timeout: 30_000 });
  for (const [index, id] of checkIds.entries()) {
    await expect(rows.nth(index)).toHaveAttribute("data-check", id);
    await expect(rows.nth(index)).toHaveAttribute("data-status", /^(pass|fail|skip)$/);
  }
  // Each failure says what to do.
  for (const row of await main.locator('[data-status="fail"]').all()) {
    await expect(row.locator("span").nth(2)).not.toBeEmpty();
  }
  // Git is new enough on every machine that runs these tests.
  await expect(window.locator('[data-check="git"]')).toHaveAttribute("data-status", "pass");

  // Done: the first run's note and the start page's pointer go, and stay gone.
  await firstRun.getByRole("button", { name: "Done" }).click();
  await expect(firstRun).toBeHidden();
  await window.reload();
  await expect(main.getByRole("heading", { level: 1, name: "Doctor" })).toBeVisible();
  await expect(firstRun).toBeHidden();
  await window.goBack();
  await expect(main.getByRole("heading", { level: 1, name: "Welcome to Loom" })).toBeVisible();
  await expect(beforeYouStart).toBeHidden();

  // Settings opens Doctor too.
  await openSettings(window);
  await main.getByRole("link", { name: "Open Doctor" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Doctor" })).toBeVisible();
});
