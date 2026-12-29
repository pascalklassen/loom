// Workspace journeys, against the fake agent: two workspaces in one Project each get
// their own Worktree, and each agent's edits stay in its own; closing removes
// the Worktree.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { runGit } from "../apps/server/src/git/git-runner.ts";
import {
  addProject,
  expect,
  openCode,
  openWaiting,
  saveCommand,
  sidebar,
  startWorkspace,
  test,
  topBar,
  treeRow,
} from "./fixtures.ts";

const transcript = (page: Page) => page.getByRole("log", { name: "Transcript" });
const workspaceState = (page: Page) => page.getByRole("main").getByTestId("workspace-state");

/** Allows the write a workspace's agent asks for, and waits for the agent to finish. */
async function allowWrite(page: Page, file: string) {
  const approval = openWaiting(page, "Approval");
  await approval.getByRole("button", { name: "Allow", exact: true }).click();
  await expect(transcript(page).getByText(`Wrote ${file}.`).last()).toBeVisible();
  await expect(workspaceState(page)).toHaveText("Idle");
}

/** Starts a workspace that writes `file`, allows the write, and waits for the agent to finish. */
async function writingWorkspace(page: Page, project: string, file: string, text: string) {
  await startWorkspace(page, project, `write ${file} ${text}`);
  await allowWrite(page, file);
}

test("two workspaces run side by side in one Project without touching each other's files", async ({
  window,
  repo,
  userData,
}) => {
  const path = await repo("side-by-side");
  await addProject(window, path);

  await writingWorkspace(window, "side-by-side", "shared.txt", "from Workspace one");
  await writingWorkspace(window, "side-by-side", "shared.txt", "from Workspace two");

  const root = join(userData, "worktrees", "side-by-side");
  const first = join(root, "write-shared-txt-from-workspace-one", "shared.txt");
  const second = join(root, "write-shared-txt-from-workspace-two", "shared.txt");
  expect(readFileSync(first, "utf8")).toBe("from Workspace one\n");
  expect(readFileSync(second, "utf8")).toBe("from Workspace two\n");
  expect(existsSync(join(path, "shared.txt"))).toBe(false);

  // The sidebar lists both under the Project, the newer on top.
  const tree = await sidebar(window);
  const rows = tree
    .getByRole("list", { name: "In side-by-side" })
    .getByRole("link", { name: /^write shared\.txt/ });
  await expect(rows).toHaveText([
    "write shared.txt from Workspace two",
    "write shared.txt from Workspace one",
  ]);
  await treeRow(tree, "write shared.txt from Workspace one").click();
  await expect(workspaceState(window)).toHaveText("Idle");
  // Its code is on its own branch (the prefix is the machine's git username, if it has one).
  await openCode(window, "Files");
  await expect(window.getByTestId("branch")).toContainText("write-shared-txt-from-workspace-one");
});

test("setup output shows on the Workspace, and closing asks before discarding changes", async ({
  window,
  repo,
  userData,
}) => {
  await addProject(window, await repo("closing"));
  await saveCommand(
    window,
    "closing",
    "Setup command",
    // Prints, then takes about two seconds, so the output shows before the agent starts.
    // The setup command runs in cmd.exe on Windows and /bin/sh elsewhere.
    process.platform === "win32"
      ? "echo setting things up && ping -n 3 127.0.0.1 >nul"
      : "echo setting things up && sleep 2",
  );

  await startWorkspace(window, "closing", "write draft.txt unsaved");
  await expect(workspaceState(window)).toHaveText("Running setup");
  await expect(window.getByLabel("Setup output")).toContainText("setting things up");
  await allowWrite(window, "draft.txt");
  const worktree = join(userData, "worktrees", "closing", "write-draft-txt-unsaved");
  expect(existsSync(join(worktree, "draft.txt"))).toBe(true);

  await topBar(window)
    .getByRole("button", { name: /^More for/ })
    .click();
  await window.getByRole("menuitem", { name: "Close…" }).click();
  const dialog = window.getByRole("dialog", { name: "Close without landing?" });
  await expect(dialog).toContainText("draft.txt");
  await dialog.getByRole("button", { name: "Discard and close" }).click();
  // Removing the Worktree can wait on Windows CI's file system (see the
  // golden journey's "Landed" wait), so closing gets the same room.
  await expect(
    window.getByRole("status").filter({ hasText: "Closed without landing." }),
  ).toBeVisible({
    timeout: 15_000,
  });
  expect(existsSync(worktree)).toBe(false);
  await expect(workspaceState(window)).toHaveText("Closed");
  // Its chat stays, to read only.
  await expect(transcript(window)).toContainText("Wrote draft.txt.");
  await expect(window.getByRole("textbox", { name: "Message" })).toHaveCount(0);
});

test("a selection sent as context reaches the agent's next turn, and the next diff shows the fix", async ({
  window,
  repo,
}) => {
  await addProject(window, await repo("reviewing"));
  await writingWorkspace(window, "reviewing", "notes.txt", "first draft");

  // Open the agent's file from Files and select its first line.
  await openCode(window, "Files");
  await window.getByRole("treeitem", { name: "notes.txt", exact: true }).click();
  const editor = window.locator('[data-code-surface="file-view"]');
  await expect(editor).toHaveAttribute("aria-busy", "false");
  await expect(editor.locator(".view-lines")).toContainText("first draft");
  await editor.locator(".view-line").first().click();
  await window.keyboard.press("Home");
  await window.keyboard.press("Shift+End");

  // The grip at the selection's end opens the chat beside the code, with its lines as a chip on the composer.
  const grip = editor.locator("[data-selection-grip]");
  await expect(grip).toHaveAttribute("aria-label", "Add line 1 to the agent context");
  await grip.click();
  const composer = window.getByRole("form", { name: "Send a message" });
  await expect(composer.getByRole("list", { name: "Context" })).toHaveText("notes.txt:1");
  await composer.getByRole("textbox", { name: "Message" }).fill("write notes.txt second draft");
  await composer.getByRole("button", { name: "Send" }).click();

  // The agent's next turn got the lines as a mention before the words, and acts on them.
  await expect(transcript(window)).toContainText("@notes.txt#L1");
  await openWaiting(window, "Approval").getByRole("button", { name: "Allow", exact: true }).click();
  await expect(composer.getByRole("button", { name: "Stop" })).toHaveCount(0);

  // The changes come back in the chat's place.
  await openCode(window, "Changes");
  await window.getByRole("button", { name: /^notes\.txt untracked/ }).click();
  const diff = window.locator('[data-code-surface="review-diff"]');
  await expect(diff).toHaveAttribute("aria-busy", "false");
  await expect(
    diff.locator(".modified-in-monaco-diff-editor .view-lines:not(.line-delete)"),
  ).toContainText("second draft");
});

test("a failing check shows its trimmed tail, and Send to Claude gives the tail to the Session", async ({
  window,
  repo,
}) => {
  await addProject(window, await repo("checking"));
  await saveCommand(
    window,
    "checking",
    "Check command",
    "node -e \"console.log('error TS2304: early trouble');for(let i=1;i<=300;i++)console.log('line '+i);process.exitCode=2\"",
  );

  // The Check is in the bar, which is there once something changed.
  await writingWorkspace(window, "checking", "notes.txt", "to check");
  const check = window.getByRole("region", { name: "Changes so far" });
  await check.getByRole("button", { name: "Run check" }).click();
  await expect(check.getByTestId("check-state")).toHaveText("Check failed");
  const output = check.getByLabel("Check output", { exact: true });
  await expect(output).toContainText("error TS2304: early trouble\n… 200 lines left out\nline 201");
  await expect(output).not.toContainText("line 200\n");

  await check.getByRole("button", { name: "Send to Claude" }).click();
  await expect(transcript(window)).toContainText("failed with exit code 2");
  await expect(transcript(window)).toContainText("… 200 lines left out");
  // The fake agent echoes the whole tail a chunk at a time; Windows' timers
  // stretch each 5 ms pause to about 15 ms, which took over 5 s on a busy runner.
  await expect(workspaceState(window)).toHaveText("Idle", { timeout: 20_000 });
});

test("a Workspace lands on the base branch from the Land dialog, and closes", async ({
  window,
  repo,
}) => {
  const path = await repo("landing");
  await addProject(window, path);
  await writingWorkspace(window, "landing", "feature.txt", "landed from Loom");

  // The bar on the message box holds what it changed, and Land.
  const bar = window.getByRole("region", { name: "Changes so far" });
  await bar.getByRole("button", { name: /1 file changed/ }).click();
  await bar.getByRole("button", { name: /^feature\.txt/ }).click();
  await expect(bar.getByRole("region", { name: "Changes in feature.txt" })).toContainText(
    "landed from Loom",
  );
  await bar.getByRole("button", { name: "Land", exact: true }).click();
  const dialog = window.getByRole("dialog", { name: "Land on main" });
  // No check command: the person says why they land anyway.
  const land = dialog.getByRole("button", { name: "Land on main" });
  await expect(land).toBeDisabled();
  await dialog
    .getByRole("textbox", { name: "Why land without a green check" })
    .fill("A one-line file; nothing to check.");
  // The commit title starts as the workspace's title, and the person may reword it.
  const title = dialog.getByRole("textbox", { name: "Commit title" });
  await expect(title).toHaveValue("write feature.txt landed from Loom");
  await title.fill(" ");
  await expect(land).toBeDisabled();
  await title.fill("Add feature.txt");
  await land.click();

  // Removing the Worktree can wait on Windows CI's file system (see the
  // golden journey's "Landed" wait), so closing gets the same room.
  await expect(window.getByRole("status").filter({ hasText: "Landed on main as" })).toContainText(
    "A one-line file; nothing to check.",
    { timeout: 15_000 },
  );
  await expect(workspaceState(window)).toHaveText("Landed");
  expect(readFileSync(join(path, "feature.txt"), "utf8").replaceAll("\r\n", "\n")).toBe(
    "landed from Loom\n",
  );
  const { stdout } = await runGit(["log", "-1", "--format=%s", "main"], {
    cwd: path,
    kind: "read",
  });
  expect(stdout.trim()).toBe("Add feature.txt");
});

test("a Page starts a Workspace, and once that has landed says what it changed", async ({
  window,
  repo,
}) => {
  await addProject(window, await repo("kiosk"));
  const nav = await sidebar(window);
  await nav.getByRole("button", { name: /^Search/ }).click();
  await window.keyboard.type("Opening hours");
  await window.getByRole("option", { name: /^New Page “Opening hours”/ }).click();
  const text = window.getByRole("textbox", { name: "Text" });
  await expect(text).toBeFocused();
  await window.keyboard.type("Say on the sign when the kiosk is open.");

  await topBar(window).getByRole("button", { name: "Start Workspace" }).click();
  const dialog = window.getByRole("dialog", { name: "New Workspace" });
  await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue("Opening hours");
  await dialog.getByRole("textbox", { name: "First message" }).fill("write sign.txt open at nine");
  await dialog.getByRole("button", { name: /^Create/ }).click();
  await allowWrite(window, "sign.txt");
  await window
    .getByRole("region", { name: "Changes so far" })
    .getByRole("button", { name: "Land", exact: true })
    .click();
  const landing = window.getByRole("dialog", { name: "Land on main" });
  await landing.getByRole("textbox", { name: "Why land without a green check" }).fill("A sign.");
  await landing.getByRole("button", { name: "Land on main" }).click();
  await expect(workspaceState(window)).toHaveText("Landed", { timeout: 15_000 });

  // Back on the Page, its line has the Result, which Claude wrote meanwhile.
  await window.getByRole("link", { name: "Started from Opening hours" }).click();
  await expect(text).toHaveText("Say on the sign when the kiosk is open.");
  const line = window
    .getByRole("list", { name: "Workspaces from this Page" })
    .getByRole("listitem");
  await line.getByRole("button", { name: /^Landed today/ }).click();
  const result = line.getByRole("textbox", { name: /changed$/ });
  await expect(result).toHaveValue("It changed sign.txt.");

  // The person's own words stay, also after a reload.
  await result.fill("The sign says nine.");
  await result.press("Enter");
  await window.reload();
  await line.getByRole("button", { name: /^Landed today/ }).click();
  await expect(result).toHaveValue("The sign says nine.");
});
