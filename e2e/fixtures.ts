// Launches the built desktop app with its own profile, and makes the git
// repositories journeys add as Projects.
//
// A journey written against `ui` also runs against a Loom with no window:
// LOOM_E2E_SIGN_IN names a sign-in link from `loom link`, and `ui` is then a
// Chromium tab signed in through it. LOOM_E2E_PROJECTS names a folder that Loom
// sees at the same path, where `repo` makes repositories.

import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import {
  _electron,
  chromium,
  expect,
  test as base,
  type Browser,
  type BrowserContextOptions,
  type ElectronApplication,
  type Locator,
  type Page,
} from "@playwright/test";
import { makeRepo } from "../apps/server/src/testing/git-repo.ts";

const desktopDir = join(import.meta.dirname, "..", "apps", "desktop");
// Resolved on launch: a run against a container has no Electron installed.
const electronPath = () => createRequire(join(desktopDir, "package.json"))("electron") as string;

/** The repositories a test made, by its profile folder. */
const reposOf = new Map<string, string[]>();

export const test = base.extend<{
  userData: string;
  app: ElectronApplication;
  window: Page;
  /** The desktop window, or a browser tab on the Loom LOOM_E2E_SIGN_IN signs in to. */
  ui: Page;
  /** Makes a git repository named `name`; deleted after the test. */
  repo: (name?: string) => Promise<string>;
}>({
  // Playwright reads a fixture's dependencies from this pattern; none here.
  // oxlint-disable-next-line no-empty-pattern
  userData: async ({}, use) => {
    const userData = mkdtempSync(join(tmpdir(), "loom-e2e-"));
    const repos: string[] = [];
    reposOf.set(userData, repos);
    await use(userData);
    reposOf.delete(userData);
    // The app depends on the profile, so it has closed by now: nothing it ran
    // still holds a file here or in the test's repositories (Windows refuses
    // to remove a folder a process works in or watches).
    for (const dir of [userData, ...repos]) {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  },
  app: async ({ userData }, use) => {
    const app = await launchApp(userData);
    await use(app);
    await app.close();
  },
  window: async ({ app }, use) => {
    await use(await desktopWindow(app));
  },
  ui: async ({ userData }, use) => {
    const signIn = process.env.LOOM_E2E_SIGN_IN;
    if (!signIn) {
      const app = await launchApp(userData);
      await use(await desktopWindow(app));
      await app.close();
      return;
    }
    const browser = await chromium.launch();
    try {
      const tab = await (await browser.newContext()).newPage();
      await tab.goto(signIn);
      await tab.waitForURL((url) => url.pathname === "/");
      await use(tab);
    } finally {
      await browser.close();
    }
  },
  // oxlint-disable-next-line no-empty-pattern
  // Removed with the profile, after the app that uses them has closed.
  repo: async ({ userData }, use) => {
    const made = reposOf.get(userData)!;
    await use(async (name) => {
      const path = await makeRepo(name, "main", process.env.LOOM_E2E_PROJECTS || undefined);
      made.push(dirname(path));
      return path;
    });
  },
});

/**
 * Starts the built desktop app on the profile in `userData`. Sessions run the
 * scripted fake agent (apps/server/src/agents/fake/scenarios.ts) unless
 * `agent` says `claude`, the installed CLI.
 */
export function launchApp(
  userData: string,
  {
    agent = "fake",
    args = [],
    env = {},
  }: { agent?: "fake" | "claude"; args?: string[]; env?: Record<string, string> } = {},
): Promise<ElectronApplication> {
  const command = appCommand(userData, args);
  return _electron.launch({
    executablePath: command.path,
    args: command.args,
    env: { ...command.env, LOOM_AGENT: agent, ...env },
  });
}

/** How the built app is started on the profile in `userData`. */
function appCommand(userData: string, args: string[]) {
  // LOOM_E2E_APP names an installed Loom.exe: the journeys then run against
  // the installed build instead of the source checkout's.
  const installed = process.env.LOOM_E2E_APP;
  return {
    path: installed ?? electronPath(),
    args: [...(installed ? [] : [desktopDir]), ...args],
    env: {
      ...productionEnv(),
      LOOM_USER_DATA_DIR: userData,
      // Worktrees go beside the profile, never into the real home.
      LOOM_WORKTREE_ROOT: join(userData, "worktrees"),
      // An installed build would otherwise look for updates on GitHub.
      LOOM_DISABLE_UPDATES: "1",
      // The window stays off the screen; LOOM_E2E_SHOW=1 shows it, to watch a run.
      LOOM_E2E_HIDDEN: process.env.LOOM_E2E_SHOW === "1" ? "0" : "1",
    },
  };
}

/** Starts Loom a second time on a profile it already runs on; done once that start has ended. */
export async function startAgain(userData: string, args: string[] = []): Promise<void> {
  const command = appCommand(userData, args);
  // Without the sandbox on Linux, as Playwright starts the first.
  const sandbox = process.platform === "linux" ? ["--no-sandbox"] : [];
  const second = spawn(command.path, [...sandbox, ...command.args], {
    env: command.env,
    stdio: "ignore",
  });
  await once(second, "exit");
}

export { expect };

/**
 * The app's window, once the web app has rendered. Hidden, it never gets the
 * system's focus, so Chromium is told to act focused: keyboard events and
 * `document.hasFocus()` then behave as in a window in front.
 */
export async function desktopWindow(app: ElectronApplication): Promise<Page> {
  const window = await app.firstWindow();
  if (process.env.LOOM_E2E_SHOW !== "1") {
    const devtools = await window.context().newCDPSession(window);
    await devtools.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  }
  // Starting the app is the fixture's wait, not the test's: on a busy CI
  // runner the server and the bundle together took longer than the 5 s a
  // test's first check allows (CI run 48163190465).
  await window.locator("#root > *").first().waitFor({ timeout: 60_000 });
  return window;
}

/** This environment without the variables `pnpm dev` sets. */
function productionEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== "LOOM_DEV_ORIGIN" && key !== "LOOM_SERVER_PORT") {
      env[key] = value;
    }
  }
  return env;
}

/** Opens the Doctor tab, whose live updates show a test stream from the server. */
export async function openTicks(page: Page): Promise<void> {
  // Wait for the first load, so its own navigation can't follow this one.
  await page.getByTestId("health").waitFor();
  await page.goto(new URL("/?tab=doctor", page.url()).href);
  await page.getByRole("region", { name: "Live updates" }).waitFor();
}

/** The tick count on the page, once one is shown. */
export async function tickCount(page: Page): Promise<number> {
  const output = page.getByTestId("tick-count");
  await output.filter({ hasText: /^\d+$/ }).waitFor();
  return Number(await output.textContent());
}

/** The pid of the server's utilityProcess. */
export async function serverPid(app: ElectronApplication): Promise<number> {
  const pid = await app.evaluate(
    ({ app: electronApp }) =>
      electronApp.getAppMetrics().find((metric) => metric.name === "Loom server")?.pid,
  );
  if (pid === undefined) throw new Error("No Loom server process");
  return pid;
}

/**
 * A thread's Waiting point card ("Approval" or "Question") in its tab:
 * above the composer while it is open, the Transcript's record of it once it
 * is answered or withdrawn. For a thread with one Waiting point.
 */
export function waitingCard(page: Page, kind: "Approval" | "Question"): Locator {
  return page.getByRole("region", { name: kind, exact: true });
}

/** The thread's open Waiting point card: only an open one has buttons. */
export function openWaiting(page: Page, kind: "Approval" | "Question"): Locator {
  return waitingCard(page, kind).filter({ has: page.getByRole("button") });
}

/** The workspace tree, once it shows. */
/** The wide workbench's left rail: it switches the left area between Workspaces, Files, Changes and Threads. */
export function leftRail(page: Page): Locator {
  return page.getByRole("navigation", { name: "Left rail" });
}

/** The wide workbench's right rail: Needs you, Doctor and Settings. */
export function rightRail(page: Page): Locator {
  return page.getByRole("navigation", { name: "Right rail" });
}

export async function workspaceTree(page: Page): Promise<Locator> {
  const tree = page.getByRole("navigation", { name: "Workspaces" });
  await tree.waitFor();
  return tree;
}

/** A Project's link in `tree`; its name goes on with how many Workspaces it has. */
export function projectLink(tree: Locator, name: string): Locator {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return tree.getByRole("link", { name: new RegExp(`^${escaped}(?![\\w-])`) });
}

/** Adds a Project from the workspace tree by typing its path, as a browser does. */
export async function addProject(page: Page, path: string): Promise<void> {
  const tree = await workspaceTree(page);
  // An empty tree offers a second "Add a Project" button; either opens the dialog.
  await tree.getByRole("button", { name: "Add a Project" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Add a Project" });
  const form = dialog.getByRole("form", { name: "Add a Project" });
  await form.getByRole("textbox").fill(path);
  await form.getByRole("button", { name: "Add" }).click();
  await dialog.waitFor({ state: "hidden" });
  await projectLink(tree, basename(path)).waitFor();
}

/** Selects a Project in the workspace tree, which opens its threads (Chats) and Commands. */
export async function selectProject(page: Page, projectName: string): Promise<void> {
  await projectLink(await workspaceTree(page), projectName).click();
  await page
    .getByRole("main")
    .getByRole("heading", { level: 1, name: projectName, exact: true })
    .waitFor();
}

/** Starts a Chat in a Project with its first message, and waits for its thread to open. */
export async function startChat(page: Page, projectName: string, text: string): Promise<void> {
  await selectProject(page, projectName);
  const form = page.getByRole("main").getByRole("form", { name: "Start a Chat" });
  await form.getByRole("textbox", { name: "Message" }).fill(text);
  await form.getByRole("button", { name: "Send" }).click();
  await page.waitForURL((url) => /^[0-9a-f-]{36}$/.test(url.searchParams.get("thread") ?? ""));
}

/**
 * Starts a workspace from the workspace tree with its first message, its
 * title, and waits for it to open.
 */
export async function startWorkspace(page: Page, projectName: string, text: string): Promise<void> {
  const tree = await workspaceTree(page);
  await tree.getByRole("button", { name: `New Workspace in ${projectName}`, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New Workspace" });
  await dialog.getByRole("textbox", { name: "First message" }).fill(text);
  await dialog.getByRole("button", { name: /^Create/ }).click();
  // The workbench may name the active tab after it in the URL.
  await page.waitForURL(/\/workspaces\/[0-9a-f-]{36}(\?|$)/);
  await dialog.waitFor({ state: "hidden" });
}

/**
 * A browser tab signed in to the app's server through "Open in browser",
 * made with `context` (a phone's viewport, say). Close the returned browser
 * when done.
 */
export async function openBrowserTab(
  app: ElectronApplication,
  context: BrowserContextOptions = {},
): Promise<{ browser: Browser; tab: Page }> {
  // Stand in for the default browser: record the URL main hands to the OS.
  await app.evaluate(({ shell }) => {
    const opened: string[] = [];
    (globalThis as { opened?: string[] }).opened = opened;
    shell.openExternal = async (url) => void opened.push(url);
  });
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()?.getMenuItemById("open-in-browser")?.click(),
  );
  let url = "";
  await expect
    .poll(async () => {
      url = await app.evaluate(() => (globalThis as { opened?: string[] }).opened?.[0] ?? "");
      return url;
    })
    .not.toBe("");
  const browser = await chromium.launch();
  const tab = await (await browser.newContext(context)).newPage();
  await tab.goto(url);
  await tab.waitForURL((u) => u.pathname === "/");
  return { browser, tab };
}
