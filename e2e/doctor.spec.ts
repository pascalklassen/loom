// Phase 5 journey, in the workbench (plan step 8.18): the first run points at
// the Doctor tab, which starts with "Before you start" and shows each check
// passing or failing with a fix.

import { expect, test } from "./fixtures.ts";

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
  // The empty workspace tree points at the checks.
  const tree = window.getByRole("navigation", { name: "Workspaces" });
  const beforeYouStart = tree.getByRole("button", { name: "Before you start: check this machine" });
  await beforeYouStart.click();
  const main = window.getByRole("main");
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

  // Done: the first run's note and the tree's pointer go, and stay gone.
  await firstRun.getByRole("button", { name: "Done" }).click();
  await expect(firstRun).toBeHidden();
  await expect(beforeYouStart).toBeHidden();
  await window.reload();
  await expect(main.getByRole("heading", { level: 1, name: "Doctor" })).toBeVisible();
  await expect(firstRun).toBeHidden();
  await expect(beforeYouStart).toBeHidden();

  // The top bar opens the Doctor too.
  await window.getByRole("banner").getByRole("button", { name: "Doctor", exact: true }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Doctor" })).toBeVisible();
});
