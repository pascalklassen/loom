// Plan steps 6.7, 8.5 and 8.17: on a phone's screen the workbench shows one
// panel at a time, with a switcher at the bottom. The Needs-you inbox lists
// what waits on the person across Projects, a Waiting point is answered there
// with a thumb, and menus do what drags do on a wide screen.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import {
  addProject,
  expect,
  openBrowserTab,
  projectLink,
  selectProject,
  startChat,
  test,
} from "./fixtures.ts";

const phone = {
  viewport: { width: 360, height: 780 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  userAgent:
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36",
};

/** A thread is open: the workbench's URL names its Session. */
const openThread = (url: URL) => /^[0-9a-f-]{36}$/.test(url.searchParams.get("thread") ?? "");

/** Nothing on the page is wider than the screen. */
const pageWidth = (page: Page) => page.evaluate<number>("document.documentElement.scrollWidth");

test("a phone answers a Waiting point from Needs you, and works one panel at a time", async ({
  app,
  window,
  repo,
}) => {
  const blog = await repo("blog");
  writeFileSync(join(blog, "notes.txt"), "Draft the post.\n");
  await addProject(window, await repo("shop"));
  await addProject(window, blog);
  await startChat(window, "shop", "approve the write");
  await startChat(window, "blog", "hang on");

  const { browser, tab } = await openBrowserTab(app, phone);
  try {
    // No docked areas: one panel shows, the workspace tree while nothing is
    // chosen, and the switcher below offers the others at a thumb's height.
    const switcher = tab.getByRole("navigation", { name: "Panels" });
    const panel = (name: string) => switcher.getByRole("button", { name, exact: true });
    await expect(tab.getByRole("group", { name: "Areas" })).toHaveCount(0);
    await expect(panel("Workspaces")).toHaveAttribute("aria-current", "true");
    await expect(tab.getByRole("navigation", { name: "Workspaces" })).toBeVisible();
    for (const name of ["Workspaces", "Files", "Changes", "Agent"]) {
      expect((await panel(name).boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
    expect(await pageWidth(tab)).toBeLessThanOrEqual(360);

    // The top bar opens the Needs-you inbox.
    await tab.getByRole("button", { name: "Needs you (1 waiting)" }).tap();
    await expect(tab).toHaveURL(/[?&]panel=inbox/);

    // Only what waits is listed: the working Chat isn't.
    const waiting = tab.getByRole("list", { name: "Waiting for you" });
    await expect(waiting.getByRole("article")).toHaveCount(1);
    const shop = waiting.getByRole("article", { name: "approve the write" });
    await expect(shop.getByRole("link")).toContainText("shop");

    const allow = shop
      .getByRole("region", { name: "Approval for approve the write" })
      .getByRole("button", { name: "Allow", exact: true });
    const box = await allow.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(await pageWidth(tab)).toBeLessThanOrEqual(360);

    await allow.tap();
    // The card stays a moment, with its outcome, while the Session finishes.
    await expect(shop.getByRole("status")).toHaveText("Allow. Answered in a browser.");

    // Its thread shows in the Agent panel in place of the inbox, and fits the screen too.
    await shop.getByRole("link").tap();
    await expect(tab).toHaveURL(openThread);
    await expect(panel("Agent")).toHaveAttribute("aria-current", "true");
    await expect(tab.getByRole("log", { name: "Transcript" })).toContainText("Done.");
    expect(await pageWidth(tab)).toBeLessThanOrEqual(360);
    const answered = new URL(tab.url());

    // The desktop shows the same answer.
    await selectProject(window, "shop");
    await window
      .getByRole("list", { name: "Threads" })
      .getByRole("link", { name: "approve the write" })
      .click();
    await expect(
      window.getByRole("log", { name: "Transcript" }).getByRole("region", { name: "Approval" }),
    ).toContainText("Answered in a browser");
    await expect(tab.getByRole("button", { name: /^Needs you/ })).toHaveAccessibleName("Needs you");

    // The workspace tree, from the switcher: a Project shows its threads in the Agent panel.
    await panel("Workspaces").tap();
    await projectLink(tab.getByRole("navigation", { name: "Workspaces" }), "blog").tap();
    await expect(panel("Agent")).toHaveAttribute("aria-current", "true");
    await tab.getByRole("list", { name: "Threads" }).getByRole("link", { name: "hang on" }).tap();
    await expect(tab).toHaveURL(openThread);
    await expect(tab.getByTestId("chat-state")).toHaveText("Working");

    // Files: tapping a file shows it as the tab, which the switcher then offers.
    await panel("Files").tap();
    await tab.getByRole("treeitem", { name: "notes.txt" }).tap();
    await expect(panel("notes.txt")).toHaveAttribute("aria-current", "true");
    await expect(tab).toHaveURL((url) => url.searchParams.get("tab") === "file:notes.txt");
    expect(await pageWidth(tab)).toBeLessThanOrEqual(360);

    // Nothing is dragged: the tab's menu adds it to the agent's context, and
    // the Agent panel shows with the file on its composer.
    await tab.getByRole("button", { name: "Tab menu" }).tap();
    await tab.getByRole("menuitem", { name: "Add to agent context" }).tap();
    await expect(panel("Agent")).toHaveAttribute("aria-current", "true");
    await expect(tab.getByRole("list", { name: "Context" })).toContainText("notes.txt");
    expect(await pageWidth(tab)).toBeLessThanOrEqual(360);

    // Changes are a Workspace's: at a Project the panel says so, and fits.
    await panel("Changes").tap();
    await expect(tab.getByText(/^Changes are a Workspace's/)).toBeVisible();
    expect(await pageWidth(tab)).toBeLessThanOrEqual(360);

    // A push notification's link names the thread alone: it lands there.
    const pushed = new URL(answered.pathname, answered);
    pushed.searchParams.set("thread", answered.searchParams.get("thread") ?? "");
    await tab.goto(pushed.href);
    await expect(panel("Agent")).toHaveAttribute("aria-current", "true");
    await expect(tab.getByRole("log", { name: "Transcript" })).toContainText("Done.");
  } finally {
    await browser.close();
  }
});

test("Chrome finds Loom installable, and its service worker caches nothing", async ({
  app,
  window,
}) => {
  // "Open in browser" works once the server answers.
  await window.getByTestId("health").filter({ hasText: "Server ok" }).waitFor();
  const { browser, tab } = await openBrowserTab(app, phone);
  try {
    const scope = await tab.evaluate<string>("navigator.serviceWorker.ready.then((r) => r.scope)");
    expect(new URL(scope).pathname).toBe("/");

    const devtools = await tab.context().newCDPSession(tab);
    const { errors, manifest } = (await devtools.send("Page.getAppManifest")) as {
      errors: unknown[];
      manifest?: { name?: string; display?: string; startUrl?: string };
    };
    expect(errors).toEqual([]);
    expect(manifest).toMatchObject({ name: "Loom", display: "kStandalone" });
    expect(new URL(manifest?.startUrl ?? "").pathname).toBe("/needs-you");
    const { installabilityErrors } = await devtools.send("Page.getInstallabilityErrors");
    expect(installabilityErrors).toEqual([]);

    // Nothing is cached, even after a reload under the worker's control.
    await tab.reload();
    await tab.getByRole("navigation", { name: "Workspaces" }).waitFor();
    expect(await tab.evaluate("navigator.serviceWorker.controller !== null")).toBe(true);
    expect(await tab.evaluate("caches.keys()")).toEqual([]);
  } finally {
    await browser.close();
  }
});

test("a page opened from outside the site, as the installed app's icon does, opens signed in", async ({
  app,
  window,
}) => {
  await window.getByTestId("health").filter({ hasText: "Server ok" }).waitFor();
  const { browser, tab } = await openBrowserTab(app, phone);
  try {
    // A link on a page of no site: following it is a cross-site navigation,
    // so the SameSite=Strict cookie stays behind, as on an Android launch.
    const target = new URL("/needs-you", tab.url()).href;
    await tab.goto("about:blank");
    await tab.setContent(`<a href="${target}">Loom</a>`);
    await tab.getByRole("link", { name: "Loom" }).tap();
    // The old Needs-you address opens the inbox in the workbench.
    await expect(tab.getByRole("heading", { name: "Needs you", level: 1 })).toBeVisible();
    await expect(tab).toHaveURL(/\/\?panel=inbox$/);

    // A browser that isn't signed in still hears so.
    const stranger = await (await browser.newContext(phone)).newPage();
    await stranger.goto(target);
    await expect(stranger.getByText(/^Not signed in\. Open a new sign-in link/)).toBeVisible();
  } finally {
    await browser.close();
  }
});
