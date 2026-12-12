// The golden journey (plan steps 5.9 and 8.18): one change from a prompt to the
// base branch, in the workbench, with the fake agent. Add a Project, start a
// Workspace from the workspace tree, the agent writes a file, open it from the
// Files panel, edit it and save it, stage its hunk in its diff and commit it,
// the check passes, land: the base branch gains exactly one squash commit.
// The release workflow runs it against the installed build, and a red run
// stops the release. CI also runs it in a browser against the Docker image
// (plan step 6.6; see `ui` in fixtures.ts).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { runGit } from "../apps/server/src/git/git-runner.ts";
import { addProject, expect, selectProject, startWorkspace, test } from "./fixtures.ts";

const mod = process.platform === "darwin" ? "Meta" : "Control";

const transcript = (page: Page) => page.getByRole("log", { name: "Transcript" });
const workspaceState = (page: Page) => page.getByRole("main").getByTestId("workspace-state");

async function allowWrite(page: Page, file: string) {
  const approval = transcript(page).getByRole("region", { name: "Approval" }).last();
  // The Write's diff, in the row above the approval, draws a moment after the
  // card shows and pushes it down: a press in between lands beside Allow.
  await expect(transcript(page).locator('[data-code-surface="edit-diff"]').last()).toContainText(
    file,
  );
  await approval.getByRole("button", { name: "Allow", exact: true }).click();
  await expect(transcript(page).getByText(`Wrote ${file}.`).last()).toBeVisible();
  await expect(workspaceState(page)).toHaveText("Idle");
}

test("golden journey: prompt, edit, save, stage, commit, check, land", async ({
  ui: window,
  repo,
}) => {
  // Add the Project, with a check that passes only once the person has reviewed the notes.
  const path = await repo("golden");
  await addProject(window, path);
  await selectProject(window, "golden");
  const commands = window.getByRole("form", { name: "Commands" });
  await commands
    .getByRole("textbox", { name: "Check command" })
    .fill(
      "node -e \"process.exit(require('fs').readFileSync('notes.txt','utf8').includes('reviewed')?0:1)\"",
    );
  await commands.getByRole("button", { name: "Save commands" }).click();
  await expect(window.getByText("Commands saved")).toBeVisible();

  // A new Workspace from the workspace tree: the agent writes a file in its own Worktree.
  await startWorkspace(window, "golden", "write notes.txt a first draft");
  await allowWrite(window, "notes.txt");

  // The Files panel shows the new file as it lands (the Worktree is watched);
  // a click opens it in a tab, editable since this is a Workspace.
  const treeFile = window.getByRole("treeitem", { name: "notes.txt", exact: true });
  await expect(treeFile).toBeVisible();
  await treeFile.click();
  const editor = window.locator('[data-code-surface="file-view"][data-editable]');
  await expect(editor).toHaveAttribute("aria-busy", "false");
  await expect(editor.locator(".view-lines")).toContainText("a first draft");

  // Edit it: the tab carries the unsaved draft until Ctrl S writes it into the Worktree.
  await editor.locator(".view-lines").click();
  await window.keyboard.press(`${mod}+End`);
  await window.keyboard.type("reviewed by hand");
  await window.keyboard.press("Enter");
  const fileTab = window.getByRole("tab", { name: "notes.txt", exact: true });
  await expect(fileTab).toHaveAttribute("aria-description", /Unsaved changes/);
  await window.keyboard.press(`${mod}+S`);
  await expect(fileTab).not.toHaveAttribute("aria-description", /Unsaved changes/);

  // Changes lists the new file, and its row opens its diff, with the saved edit in it.
  await window.getByRole("tab", { name: "Changes", exact: true }).click();
  await window.getByRole("button", { name: /^notes\.txt untracked/ }).click();
  const diff = window.locator('[data-code-surface="review-diff"]');
  await expect(diff).toHaveAttribute("aria-busy", "false");
  const changedSide = diff.locator(".modified-in-monaco-diff-editor .view-lines:not(.line-delete)");
  await expect(changedSide).toContainText("a first draft");
  await expect(changedSide).toContainText("reviewed by hand");

  // Stage it by its hunk, in the diff: the Changes panel lists it as staged.
  await window.getByRole("button", { name: /^Stage hunk, / }).click();
  await expect(
    window.getByRole("list", { name: /Staged/ }).getByRole("button", { name: /^notes\.txt added/ }),
  ).toBeVisible();

  // Commit it on the Workspace branch: it shows among the recent commits.
  await window.getByRole("textbox", { name: "Commit message" }).fill("Write the reviewed notes");
  await window.getByRole("button", { name: "Commit staged (1)" }).click();
  await expect(
    window.getByRole("list", { name: "Recent commits" }).getByText("Write the reviewed notes"),
  ).toBeVisible();

  // The Project's check passes on these files.
  const check = window.getByRole("region", { name: "Check" });
  await check.getByRole("button", { name: "Run check" }).click();
  await expect(check.getByTestId("check-state")).toHaveText("Check passed", { timeout: 30_000 });

  // Land: green, so no override is asked for.
  await window.getByRole("button", { name: "Land", exact: true }).click();
  const dialog = window.getByRole("dialog", { name: "Land on main" });
  await expect(dialog.getByRole("textbox", { name: "Why land without a green check" })).toHaveCount(
    0,
  );
  await dialog.getByRole("button", { name: "Land on main" }).click();
  // Landing ends by removing the Worktree. On CI's Windows runner, files just
  // written there (the agent's, the saved edit, the check's run) stay held by
  // the file system for a while after Loom has let go of them, and the
  // removal retries for up to about 4 s (worktrees/remove-tree.ts); the same
  // landing takes about 0.6 s on a desktop.
  await expect(workspaceState(window)).toHaveText("Landed", { timeout: 15_000 });
  expect(readFileSync(join(path, "notes.txt"), "utf8").replaceAll("\r\n", "\n")).toBe(
    "a first draft\nreviewed by hand\n",
  );
  // Exactly one squash commit on main, under the title the person confirmed,
  // whatever the branch held.
  const { stdout: mainLog } = await runGit(["log", "--format=%s", "main"], {
    cwd: path,
    kind: "read",
  });
  expect(mainLog).toBe("write notes.txt a first draft\nFirst\n");
});
