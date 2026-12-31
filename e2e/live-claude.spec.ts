// A live check, against the installed Claude Code CLI rather than the
// fake agent: a real Chat works from the desktop and from a browser, and no
// Claude process outlives the app; another finds a Page and reads it. It costs
// real usage, so it runs only when asked: `LOOM_LIVE_CLAUDE=1 pnpm e2e live-claude`.

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Page } from "@playwright/test";
import { makeRepo } from "../apps/server/src/testing/git-repo.ts";
import {
  addProject,
  desktopWindow,
  expect,
  launchApp,
  openBrowserTab,
  sidebar,
  startChat,
  test,
  treeRow,
  waitingCard,
} from "./fixtures.ts";

test.skip(
  !process.env.LOOM_LIVE_CLAUDE,
  "Set LOOM_LIVE_CLAUDE=1 to run against the installed CLI.",
);
test.setTimeout(300_000);

const transcript = (page: Page) => page.getByRole("log", { name: "Transcript" });
const chatState = (page: Page) => page.getByRole("main").getByTestId("chat-state");

/** Running Claude Code processes, by pid. */
function claudeProcesses(): Set<string> {
  if (process.platform !== "win32") {
    // The native CLI's process is named `claude`.
    const listing = execFileSync("ps", ["-eo", "pid=,comm="], { encoding: "utf8" });
    return new Set(
      listing
        .split("\n")
        .map((line) => line.trim().split(/\s+/))
        .filter(([, name]) => name === "claude")
        .map(([pid]) => pid ?? ""),
    );
  }
  const out = execFileSync("tasklist", ["/FI", "IMAGENAME eq claude.exe", "/NH", "/FO", "CSV"], {
    encoding: "utf8",
  });
  return new Set(
    out
      .split("\n")
      .filter((line) => line.includes("claude.exe"))
      .map((line) => line.split(",")[1] ?? ""),
  );
}

test("a real Chat works from the desktop and from a browser, and leaves no process behind", async () => {
  const before = claudeProcesses();
  const userData = mkdtempSync(join(tmpdir(), "loom-live-"));
  const repo = await makeRepo("live-chat");
  const app = await launchApp(userData, { agent: "claude" });
  const ours = new Set<string>();
  try {
    const window = await desktopWindow(app);
    await addProject(window, repo);
    await startChat(window, "live-chat", "Reply with the single word READY and nothing else.");
    await expect(transcript(window).getByText("READY", { exact: true })).toBeVisible({
      timeout: 120_000,
    });
    await expect(chatState(window)).toHaveText("Idle");
    for (const pid of claudeProcesses()) if (!before.has(pid)) ours.add(pid);

    // The browser asks for a file; the desktop allows it.
    const { browser, tab } = await openBrowserTab(app);
    try {
      const { pathname, search } = new URL(window.url());
      await tab.goto(new URL(pathname + search, tab.url()).href);
      const composer = tab.getByRole("form", { name: "Send a message" });
      await composer
        .getByRole("textbox", { name: "Message" })
        .fill("Use the Write tool to create hello.txt containing hi. Then reply DONE.");
      await composer.getByRole("button", { name: "Send" }).click();
      const approval = waitingCard(window, "Approval");
      await approval
        .getByRole("button", { name: "Allow", exact: true })
        .click({ timeout: 120_000 });
      await expect(waitingCard(tab, "Approval").getByRole("status")).toHaveText(
        "Allow. Answered on the desktop.",
      );
      await expect(transcript(tab).getByText("DONE", { exact: true })).toBeVisible({
        timeout: 120_000,
      });
      expect(existsSync(join(repo, "hello.txt"))).toBe(true);
      for (const pid of claudeProcesses()) if (!before.has(pid)) ours.add(pid);
    } finally {
      await browser.close();
    }
  } finally {
    await app.close();
    rmSync(userData, { recursive: true, force: true });
    rmSync(dirname(repo), { recursive: true, force: true });
  }
  expect(ours.size).toBeGreaterThan(0);
  await expect.poll(() => [...ours].filter((pid) => claudeProcesses().has(pid))).toEqual([]);
});

test("a real Chat finds a Page and reads it, without asking", async () => {
  const userData = mkdtempSync(join(tmpdir(), "loom-live-"));
  const repo = await makeRepo("live-pages");
  const app = await launchApp(userData, { agent: "claude" });
  try {
    const window = await desktopWindow(app);
    await addProject(window, repo);
    const nav = await sidebar(window);
    await treeRow(nav, "live-pages").focus();
    await nav.getByRole("button", { name: "New in live-pages" }).click();
    await window.getByRole("menuitem", { name: "Page" }).click();
    await expect(window.getByRole("textbox", { name: "Page title" })).toBeFocused();
    await window.keyboard.type("Harbour\nThe password of the harbour is HERRING.");
    await expect(treeRow(nav, "Harbour")).toBeVisible();

    await startChat(
      window,
      "live-pages",
      "Find my Page about the harbour with Loom's find tool, then read it with Loom's read tool. Reply with the password in it, and a link to the Page.",
    );
    const chat = transcript(window);
    await expect(chat).toContainText("HERRING", { timeout: 120_000 });
    await expect(chatState(window)).toHaveText("Idle", { timeout: 120_000 });
    // Both steps, with nothing to answer before them: "Ask" is the mode a chat starts in.
    // They are behind one line, unless Claude said something between them.
    const lines = chat.locator("[data-from]:not(:has([data-row])) button[aria-expanded=false]");
    while ((await lines.count()) > 0) await lines.first().click();
    await expect(chat.getByText("Searched Pages for").first()).toBeVisible();
    await expect(chat.locator('[data-tool="mcp__loom__read"]').first()).toHaveText("ReadHarbour");
    await expect(chat.locator(':not([data-tool]) > p a[href^="/pages/"]').first()).toBeVisible();
    await expect(waitingCard(window, "Approval")).toHaveCount(0);
  } finally {
    await app.close();
    rmSync(userData, { recursive: true, force: true });
    rmSync(dirname(repo), { recursive: true, force: true });
  }
});
