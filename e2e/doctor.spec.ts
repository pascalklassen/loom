// Doctor journeys: its checks are in Settings, each passing or failing with a
// fix, and what Loom can't work without shows on the page it opens on.

import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { desktopWindow, expect, launchApp, openSettings, test } from "./fixtures.ts";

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

test("Settings shows Doctor's checks, each failure with what to do", async ({ window }) => {
  await openSettings(window);
  const doctor = window.getByRole("region", { name: "Doctor" });
  const rows = doctor.getByRole("list", { name: "Checks" }).getByRole("listitem");
  await expect(rows).toHaveCount(checkIds.length, { timeout: 30_000 });
  for (const [index, id] of checkIds.entries()) {
    await expect(rows.nth(index)).toHaveAttribute("data-check", id);
    await expect(rows.nth(index)).toHaveAttribute("data-status", /^(pass|fail|skip)$/);
  }
  // Each failure says what to do.
  for (const row of await doctor.locator('[data-status="fail"]').all()) {
    await expect(row.locator("span").nth(2)).not.toBeEmpty();
  }
  // Git is new enough on every machine that runs these tests.
  await expect(doctor.locator('[data-check="git"]')).toHaveAttribute("data-status", "pass");
});

test("a new Loom says what it lacks where it opens, with the fix, until it is there", async ({
  userData,
}) => {
  // No folder can be made under a file: Loom has nowhere for its Worktrees.
  const inTheWay = join(userData, "in-the-way");
  writeFileSync(inTheWay, "");
  const app = await launchApp(userData, {
    env: { LOOM_WORKTREE_ROOT: join(inTheWay, "worktrees") },
  });
  try {
    const window = await desktopWindow(app);
    await expect(
      window.getByRole("heading", { level: 1, name: "What is your first Project called?" }),
    ).toBeVisible();
    // The machine that runs this may lack Claude Code as well.
    const missing = window.getByRole("region", { name: "Something Loom needs is missing" });
    const root = missing.getByRole("listitem").filter({ hasText: "Worktree root" });
    await expect(root).toContainText("Choose a different root in Settings.", { timeout: 30_000 });

    rmSync(inTheWay);
    await missing.getByRole("button", { name: "Check again" }).click();
    await expect(root).toBeHidden({ timeout: 30_000 });
  } finally {
    await app.close();
  }
});
