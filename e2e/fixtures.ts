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

/** The app a window belongs to; a browser tab has none. */
const appOf = new WeakMap<Page, ElectronApplication>();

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
      await signedIn(tab);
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
    // Nothing moves, so no journey meets a copy of what just went (packages/ui/src/lib/motion.ts).
    args: [...(installed ? [] : [desktopDir]), "--force-prefers-reduced-motion", ...args],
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
  appOf.set(window, app);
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

/** The page behind a sign-in link, once it has let the browser in: Loom opens a place of its own. */
export async function signedIn(page: Page): Promise<void> {
  await page.waitForURL((url) => url.pathname !== "/login");
  // Shown on every page and every screen, where a phone's sidebar is a drawer.
  await topBar(page).waitFor();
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
 * A chat's Waiting point card ("Approval" or "Question"): above the composer
 * while it is open, the Transcript's record of it once it is answered or
 * withdrawn. For a chat with one Waiting point.
 */
export function waitingCard(page: Page, kind: "Approval" | "Question"): Locator {
  return page.getByRole("region", { name: kind, exact: true });
}

/** The chat's open Waiting point card: only an open one has buttons. */
export function openWaiting(page: Page, kind: "Approval" | "Question"): Locator {
  return waitingCard(page, kind).filter({ has: page.getByRole("button") });
}

/** The sidebar, once the server has answered with the Projects. */
export async function sidebar(page: Page): Promise<Locator> {
  const nav = page.getByRole("navigation", { name: "Sidebar" });
  await nav.getByRole("list", { name: "Projects" }).or(nav.getByText("No Projects yet.")).waitFor();
  return nav;
}

/** The bar over the page: the way to the place, and the page's own buttons. In a browser also Back and Forward. */
export const topBar = (page: Page): Locator => page.getByRole("banner");

/**
 * A step back in the tab that shows. A window of the app keeps the steps of each of its tabs
 * itself, so the browser's own Back leads nowhere there.
 */
export const stepBack = (window: Page): Promise<void> =>
  window.getByRole("button", { name: "Back", exact: true }).click();

/** A row of the sidebar's tree, by the name of what it opens. */
export function treeRow(nav: Locator, name: string): Locator {
  return nav.getByRole("list", { name: "Projects" }).getByRole("link", { name, exact: true });
}

/** Picks an empty Database in the menu of New, which is open. */
export async function emptyDatabase(page: Page): Promise<void> {
  // By its key: a mouse that jumps past the way to a menu's own menu closes that.
  await page.getByRole("menuitem", { name: "Database" }).press("ArrowRight");
  await page.getByRole("menuitem", { name: "Empty" }).click();
}

/** Picks one of a tree row's "…" menu: "Move up", "Remove from Loom". */
export async function pickInRow(page: Page, name: string, item: string): Promise<void> {
  const nav = await sidebar(page);
  await treeRow(nav, name).hover();
  await nav.getByRole("button", { name: `More for ${name}`, exact: true }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

/** The choices of Settings' Appearance: "System", "Light" and "Dark". */
export const appearance = (page: Page, name: string): Locator =>
  page.getByRole("group", { name: "Appearance" }).getByRole("button", { name });

/** A Theme in Settings, by its name. */
export const themeChoice = (page: Page, name: string): Locator =>
  page.getByRole("group", { name: "Theme" }).getByRole("button", { name });

/** Opens Settings from the sidebar. */
export async function openSettings(page: Page): Promise<void> {
  await (await sidebar(page)).getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("main").getByRole("heading", { level: 1, name: "Settings" }).waitFor();
}

/** The right sidebar of a wide Code. */
export const rightSidebar = (page: Page): Locator =>
  page.getByRole("region", { name: "Right sidebar", exact: true });

/**
 * Shows Files or Changes beside the code of the Project, Workspace or chat the
 * page is at, on a wide screen.
 */
export async function openCode(page: Page, section: "Files" | "Changes"): Promise<void> {
  const show = topBar(page).getByRole("button", { name: "Show the right sidebar" });
  // While it shows, the button that hides it is its own.
  const inCode = show.or(rightSidebar(page));
  const code = topBar(page).getByRole("link", { name: "Code", exact: true });
  await inCode.or(code).first().waitFor();
  if (!(await inCode.isVisible())) await code.click();
  // Its layout has been restored.
  await page
    .getByRole("main")
    .getByRole("region", { name: "Code", exact: true })
    .and(page.locator(":not([aria-busy])"))
    .waitFor();
  await inCode.waitFor();
  if (await show.isVisible()) await show.click();
  // Changes carries how many there are after its name.
  const button = rightSidebar(page).getByRole("button", { name: new RegExp(`^${section}`) });
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
}

/**
 * Goes up from a Workspace's code or chat to the Workspace, by the way in the top bar:
 * its last step up, as a short bar leaves out the Project before it.
 */
export async function backToWorkspace(page: Page): Promise<void> {
  const way = topBar(page).getByRole("navigation", { name: "Breadcrumb" });
  await way.getByRole("link").last().click();
  await page.getByRole("main").getByTestId("workspace-state").waitFor();
}

/** The dialog New Project opens from the sidebar. */
export async function newProject(page: Page): Promise<Locator> {
  await (await sidebar(page)).getByRole("button", { name: "New Project" }).click();
  return page.getByRole("dialog", { name: "What is the Project called?" });
}

/**
 * Names a repository's folder in New Project: the desktop window through the
 * system's picker, which answers `path`, a browser by typing it.
 */
export async function giveFolder(page: Page, dialog: Locator, path: string): Promise<void> {
  const app = appOf.get(page);
  if (app) {
    await app.evaluate(({ dialog: system }, folder) => {
      system.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
    }, path);
    await dialog.getByRole("button", { name: "Choose a repository folder" }).click();
  } else {
    await dialog.getByRole("button", { name: "Add a repository folder" }).click();
    await dialog.getByRole("textbox", { name: "Repository folder" }).fill(path);
  }
  await expect(dialog.getByRole("textbox", { name: "Repository folder" })).toHaveValue(path);
}

/** Makes a Project of a repository, called what its folder is called, from the sidebar. */
export async function addProject(page: Page, path: string): Promise<void> {
  const dialog = await newProject(page);
  await giveFolder(page, dialog, path);
  await dialog.getByRole("button", { name: "Create Project" }).click();
  await dialog.waitFor({ state: "hidden" });
  await treeRow(await sidebar(page), basename(path)).waitFor();
}

/** Makes a Project without a repository, from the sidebar, which it returns. */
export async function addPlainProject(page: Page, name: string): Promise<Locator> {
  const dialog = await newProject(page);
  await dialog.getByRole("textbox", { name: "What is the Project called?" }).fill(name);
  await dialog.getByRole("button", { name: "Create Project" }).click();
  await dialog.waitFor({ state: "hidden" });
  const nav = await sidebar(page);
  await treeRow(nav, name).waitFor();
  return nav;
}

/** Makes an empty Database from New in the sidebar, which opens it, and returns its address. */
export async function addDatabase(page: Page, name: string): Promise<string> {
  const nav = await sidebar(page);
  await nav.getByRole("button", { name: "New", exact: true }).click();
  await emptyDatabase(page);
  await expect(page.getByRole("textbox", { name: "Page title" })).toBeFocused();
  await page.keyboard.type(name);
  await expect(treeRow(nav, name)).toBeVisible();
  return new URL(page.url()).pathname;
}

/** Opens a Project's page from the sidebar: its Workspaces and its Chats. */
export async function selectProject(page: Page, projectName: string): Promise<void> {
  await treeRow(await sidebar(page), projectName).click();
  await page
    .getByRole("main")
    .getByRole("heading", { level: 1, name: projectName, exact: true })
    .waitFor();
}

/** Opens a Project's settings from its "…" in the sidebar, and returns their form. */
export async function openProjectSettings(page: Page, projectName: string): Promise<Locator> {
  await pickInRow(page, projectName, "Project settings");
  const form = page.getByRole("main").getByRole("form", { name: "Project settings" });
  await form.waitFor();
  return form;
}

/** Sets one of a Project's commands in its settings, and saves it. */
export async function saveCommand(
  page: Page,
  projectName: string,
  name: "Setup command" | "Check command",
  command: string,
): Promise<void> {
  const settings = await openProjectSettings(page, projectName);
  await settings.getByRole("textbox", { name }).fill(command);
  await settings.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Project settings saved")).toBeVisible();
}

/** Starts a Chat in a Project with its first message, and waits for it to open. */
export async function startChat(page: Page, projectName: string, text: string): Promise<void> {
  await selectProject(page, projectName);
  const form = page.getByRole("main").getByRole("form", { name: "Start a Chat" });
  await form.getByRole("textbox", { name: "Message" }).fill(text);
  await form.getByRole("button", { name: "Send" }).click();
  await page.waitForURL(/\/chats\/[0-9a-f-]{36}$/);
  // The address changes first: until the chat shows, the Project's page still does.
  await form.waitFor({ state: "hidden" });
}

/**
 * Starts a Workspace from its Project's "+" with its first message, its
 * title, and waits for it to open.
 */
export async function startWorkspace(page: Page, projectName: string, text: string): Promise<void> {
  const nav = await sidebar(page);
  await treeRow(nav, projectName).hover();
  await nav.getByRole("button", { name: `New in ${projectName}`, exact: true }).click();
  await page.getByRole("menuitem", { name: "New Workspace" }).click();
  const dialog = page.getByRole("dialog", { name: "New Workspace" });
  await dialog.getByRole("textbox", { name: "First message" }).fill(text);
  await dialog.getByRole("button", { name: /^Create/ }).click();
  await page.waitForURL(/\/workspaces\/[0-9a-f-]{36}$/);
  await dialog.waitFor({ state: "hidden" });
  // The address changes first: until the Workspace shows, the page before it
  // still does, with a way to its own Code.
  await page
    .getByRole("main")
    .getByRole("heading", { level: 1, name: text, exact: true })
    .waitFor();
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
  await signedIn(tab);
  return { browser, tab };
}
