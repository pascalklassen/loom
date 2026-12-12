// Plan steps 6.7 and 8.5: on a phone's screen, the Needs-you inbox lists what
// waits on the person across Projects, and a Waiting point is answered there
// with a thumb.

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

test("a phone answers a Waiting point from Needs you", async ({ app, window, repo }) => {
  await addProject(window, await repo("shop"));
  await addProject(window, await repo("blog"));
  await startChat(window, "shop", "approve the write");
  await startChat(window, "blog", "hang on");

  const { browser, tab } = await openBrowserTab(app, phone);
  try {
    // No docked areas: the workspace tree sits behind a menu button, and the
    // top bar opens the Needs-you inbox as the column.
    await expect(tab.getByRole("button", { name: "Workspaces" })).toBeVisible();
    await expect(tab.getByRole("group", { name: "Areas" })).toHaveCount(0);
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

    // Its thread opens in place of the inbox, and fits the screen too.
    await shop.getByRole("link").tap();
    await expect(tab).toHaveURL(openThread);
    await expect(tab).not.toHaveURL(/[?&]panel=/);
    await expect(tab.getByRole("log", { name: "Transcript" })).toContainText("Done.");
    expect(await pageWidth(tab)).toBeLessThanOrEqual(360);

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

    // In the workbench the workspace tree opens in a drawer, which a link closes.
    await tab.getByRole("banner").getByRole("link", { name: "Loom", exact: true }).tap();
    await tab.getByRole("button", { name: "Workspaces" }).tap();
    const drawer = tab.getByRole("dialog", { name: "Workspaces" });
    await projectLink(drawer.getByRole("navigation", { name: "Workspaces" }), "blog").tap();
    await expect(drawer).toBeHidden();
    await tab.getByRole("list", { name: "Threads" }).getByRole("link", { name: "hang on" }).tap();
    await expect(tab).toHaveURL(openThread);
    await expect(tab.getByTestId("chat-state")).toHaveText("Working");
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
