// The golden journey (plan step 5.9): one change from a prompt to the base
// branch, with the fake agent. Add a Project, start a workspace, the agent edits,
// review the change in its diff tab, ask for a fix, the diff follows it,
// stage its hunk and commit it, the check passes, land as one squash commit.
// The release workflow runs it against the installed build, and a red run
// stops the release. CI also runs it in a browser against the Docker image
// (plan step 6.6; see `ui` in fixtures.ts).

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { addProject, expect, selectProject, startWorkspace, test } from "./fixtures.ts";

const transcript = (page: Page) => page.getByRole("log", { name: "Transcript" });
const workspaceState = (page: Page) => page.getByRole("main").getByTestId("workspace-state");

async function allowWrite(page: Page, file: string) {
  const approval = transcript(page).getByRole("region", { name: "Approval" }).last();
  await approval.getByRole("button", { name: "Allow", exact: true }).click();
  await expect(transcript(page).getByText(`Wrote ${file}.`).last()).toBeVisible();
  await expect(workspaceState(page)).toHaveText("Idle");
}

test("golden journey: prompt, edit, review, fix, check, land", async ({ ui: window, repo }) => {
  // Add the Project, with a check that passes only once the note is addressed.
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

  // A new workspace: the agent edits a file in the workspace's own Worktree.
  await startWorkspace(window, "golden", "write notes.txt a first draft");
  await allowWrite(window, "notes.txt");
  // The Files panel shows the new file as it lands: the Worktree is watched.
  await expect(window.getByRole("treeitem", { name: "notes.txt", exact: true })).toBeVisible();

  // Review the change: Changes lists the new file, and its row opens its diff.
  await window.getByRole("tab", { name: "Changes", exact: true }).click();
  await window.getByRole("button", { name: /^notes\.txt untracked/ }).click();
  const diff = window.locator('[data-code-surface="review-diff"]');
  await expect(diff).toHaveAttribute("aria-busy", "false");
  const changedSide = diff.locator(".modified-in-monaco-diff-editor .view-lines:not(.line-delete)");
  await expect(changedSide).toContainText("a first draft");

  // Ask for a fix: the agent's next turn rewrites the file, and the open diff follows.
  const composer = window.getByRole("form", { name: "Send a message" });
  await composer.getByRole("textbox", { name: "Message" }).fill("write notes.txt a reviewed draft");
  await composer.getByRole("textbox", { name: "Message" }).press("Enter");
  await allowWrite(window, "notes.txt");
  await expect(changedSide).toContainText("a reviewed draft");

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
  await expect(workspaceState(window)).toHaveText("Landed");
  expect(readFileSync(join(path, "notes.txt"), "utf8").replaceAll("\r\n", "\n")).toBe(
    "a reviewed draft\n",
  );
  // One squash commit on main, under the title the person confirmed, whatever the branch held.
  const mainLog = execFileSync("git", ["log", "--format=%s", "main"], {
    cwd: path,
    encoding: "utf8",
  });
  expect(mainLog).toBe("write notes.txt a first draft\nFirst\n");
});
