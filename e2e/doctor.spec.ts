// Phase 5 journey: the first run shows the Doctor's checks as a checklist, and
// the Doctor tab shows the same checks, each passing or failing with a fix.

import { expect, test } from "./fixtures.ts";

const checkIds = [
  "claude",
  "claude-sign-in",
  "gh",
  "git",
  "long-paths",
  "worktree-root",
  "defender",
];
/** Information or optional, so only the Doctor page shows them. */
const doctorOnly = ["path", "remote-access"];

test("the first run shows the checks as a checklist, and the Doctor shows them too", async ({
  window,
}) => {
  // The empty workspace tree points at the checks; the Projects page lists them.
  const tree = window.getByRole("navigation", { name: "Workspaces" });
  await expect(
    tree.getByRole("button", { name: "Before you start: check this machine" }),
  ).toBeVisible();
  await tree.getByRole("link", { name: "Manage Projects" }).click();
  const checklist = window.getByRole("region", { name: "Before you start" });
  const rows = checklist.getByRole("list", { name: "Checks" }).getByRole("listitem");
  await expect(rows).toHaveCount(checkIds.length, { timeout: 30_000 });
  for (const [index, id] of checkIds.entries()) {
    await expect(rows.nth(index)).toHaveAttribute("data-check", id);
    await expect(rows.nth(index)).toHaveAttribute("data-status", /^(pass|fail|skip)$/);
  }
  // Each failure says what to do.
  for (const row of await checklist.locator('[data-status="fail"]').all()) {
    await expect(row.locator("span").nth(2)).not.toBeEmpty();
  }

  await checklist.getByRole("button", { name: "Done" }).click();
  await expect(checklist).toBeHidden();
  await window.reload();
  await expect(
    window.getByRole("main").getByRole("heading", { level: 1, name: "Projects" }),
  ).toBeVisible();
  await expect(checklist).toBeHidden();

  await window.getByRole("banner").getByRole("button", { name: "Doctor", exact: true }).click();
  await expect(
    window.getByRole("main").getByRole("heading", { level: 1, name: "Doctor" }),
  ).toBeVisible();
  const doctorRows = window
    .getByRole("main")
    .getByRole("list", { name: "Checks" })
    .getByRole("listitem");
  await expect(doctorRows).toHaveCount(checkIds.length + doctorOnly.length, { timeout: 30_000 });
  await expect(doctorRows.last()).toHaveAttribute("data-check", "remote-access");
  // Git is new enough on every machine that runs these tests.
  await expect(window.locator('[data-check="git"]')).toHaveAttribute("data-status", "pass");
});
