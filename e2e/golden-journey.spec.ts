// The golden journey (plan step 5.9): one change from a prompt to the base
// branch, with the fake agent. Add a Project, start a workspace, the agent edits,
// review the change, leave a note, the agent fixes it, the check passes, land.
// The release workflow runs it against the installed build, and a red run
// stops the release. CI also runs it in a browser against the Docker image
// (plan step 6.6; see `ui` in fixtures.ts).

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

test("golden journey: prompt, edit, review, note, fix, check, land", async ({
  ui: window,
  repo,
}) => {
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

  // Review the change and leave a note on its line.
  await window.getByRole("link", { name: "Changes" }).click();
  const diff = window.locator('[data-code-surface="review-diff"]');
  await expect(diff).toHaveAttribute("aria-busy", "false");
  const changedSide = diff.locator(".modified-in-monaco-diff-editor .view-lines:not(.line-delete)");
  await expect(changedSide).toContainText("a first draft");
  await changedSide.locator(".view-line").first().click();
  const note = window.getByRole("form", { name: "Add a note" });
  await note.getByRole("textbox", { name: "Note" }).fill("write notes.txt a reviewed draft");
  await note.getByRole("button", { name: "Add note" }).click();
  await window.getByRole("button", { name: "Send the note to the agent" }).click();

  // The agent's next turn fixes it, and the next diff shows the fix.
  await window.getByRole("link", { name: "Back to the workspace" }).click();
  await expect(transcript(window)).toContainText("User comment: write notes.txt a reviewed draft");
  await allowWrite(window, "notes.txt");
  await window.getByRole("link", { name: "Changes" }).click();
  await expect(changedSide).toContainText("a reviewed draft");
  await window.getByRole("link", { name: "Back to the workspace" }).click();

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
});
