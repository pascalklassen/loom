// On a phone the sidebar is a drawer over one page at a time, and Code shows
// its files as a list, then one file, and back. The Inbox lists what waits on
// the person across Projects, a Waiting point is answered there with a thumb,
// and menus do what drags do on a wide screen.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import {
  addProject,
  expect,
  openBrowserTab,
  sidebar,
  startChat,
  test,
  topBar,
  treeRow,
} from "./fixtures.ts";

const phone = {
  viewport: { width: 360, height: 780 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  userAgent:
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36",
};

/** A chat is open: the URL names its Session. */
const openChat = (url: URL) => /\/chats\/[0-9a-f-]{36}$/.test(url.pathname);

/** Nothing on the page is wider than the screen. */
const pageWidth = (page: Page) => page.evaluate<number>("document.documentElement.scrollWidth");

test("a phone answers a Waiting point from the Inbox, and goes around by the drawer", async ({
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
    // The sidebar is away; the bar's button opens it as a drawer, which a place shuts again.
    const files = tab.getByRole("group", { name: "Show" }).getByRole("button", { name: "Files" });
    const drawer = tab.getByRole("dialog", { name: "Sidebar" });
    const openDrawer = async () => {
      await topBar(tab)
        .getByRole("button", { name: /^Show the sidebar/ })
        .tap();
      await expect(drawer).toBeVisible();
    };
    await openDrawer();
    for (const row of [
      drawer.getByRole("link", { name: "Inbox (1 waiting)" }),
      treeRow(drawer, "blog"),
    ]) {
      expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
    expect(await pageWidth(tab)).toBeLessThanOrEqual(360);
    await drawer.getByRole("link", { name: "Inbox (1 waiting)" }).tap();
    await expect(drawer).toBeHidden();
    await expect(tab).toHaveURL(/\/inbox$/);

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

    // Its chat opens in the Inbox's place, and fits the screen too.
    await shop.getByRole("link").tap();
    await expect(tab).toHaveURL(openChat);
    await expect(tab.getByRole("log", { name: "Transcript" })).toContainText("Done.");
    expect(await pageWidth(tab)).toBeLessThanOrEqual(360);
    const answered = new URL(tab.url());

    // The desktop shows the same answer.
    await treeRow(await sidebar(window), "approve the write").click();
    await expect(
      window.getByRole("log", { name: "Transcript" }).getByRole("region", { name: "Approval" }),
    ).toContainText("Answered in a browser");

    // From the drawer to the other Project's Chat, and on to its code.
    await openDrawer();
    await expect(drawer.getByRole("link", { name: "Inbox", exact: true })).toBeVisible();
    await treeRow(drawer, "hang on").tap();
    await expect(tab).toHaveURL(openChat);
    await expect(tab.getByTestId("chat-state")).toHaveText("Working");
    await topBar(tab).getByRole("link", { name: "Code" }).tap();
    // A Project's own code has files and no changes; tapping a file gives it the page.
    await expect(files).toHaveAttribute("aria-pressed", "true");
    expect((await files.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await expect(tab.getByRole("button", { name: /^Changes/ })).toHaveCount(0);
    await tab.getByRole("treeitem", { name: "notes.txt" }).tap();
    await expect(topBar(tab).getByRole("navigation", { name: "Breadcrumb" })).toContainText(
      "notes.txt",
    );
    await expect(files).toHaveCount(0);
    await expect(tab).toHaveURL((url) => url.searchParams.get("tab") === "file:notes.txt");
    expect(await pageWidth(tab)).toBeLessThanOrEqual(360);

    // Nothing is dragged: the file's menu opens the chat over the file, with the file on its composer.
    const chatOver = tab.getByRole("complementary", { name: "Chat" });
    await topBar(tab)
      .getByRole("button", { name: /^More for/ })
      .tap();
    await tab.getByRole("menuitem", { name: "Add to agent context" }).tap();
    await expect(tab.getByRole("list", { name: "Context" })).toContainText("notes.txt");
    await expect(chatOver.getByRole("heading", { name: "hang on" })).toBeVisible();
    expect(await pageWidth(tab)).toBeLessThanOrEqual(360);

    // Back from the chat is the file, and back from the file the list.
    await topBar(tab).getByRole("button", { name: "Back" }).tap();
    await expect(chatOver).toHaveCount(0);
    await expect(tab).toHaveURL((url) => url.searchParams.get("tab") === "file:notes.txt");
    await topBar(tab).getByRole("button", { name: "Back" }).tap();
    await expect(files).toHaveAttribute("aria-pressed", "true");
    expect(await pageWidth(tab)).toBeLessThanOrEqual(360);

    // An older push notification's link names the chat beside its Project: it lands there.
    const [project, chat] = answered.pathname.split("/chats/") as [string, string];
    await tab.goto(new URL(`${project}?thread=${chat}`, answered).href);
    await expect(tab).toHaveURL(answered.href);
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
  await sidebar(window);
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
    await topBar(tab).waitFor();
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
  await sidebar(window);
  const { browser, tab } = await openBrowserTab(app, phone);
  try {
    // A link on a page of no site: following it is a cross-site navigation,
    // so the SameSite=Strict cookie stays behind, as on an Android launch.
    const target = new URL("/needs-you", tab.url()).href;
    await tab.goto("about:blank");
    await tab.setContent(`<a href="${target}">Loom</a>`);
    await tab.getByRole("link", { name: "Loom" }).tap();
    // The old Needs-you address opens the Inbox.
    await expect(tab.getByRole("heading", { name: "Inbox", level: 1 })).toBeVisible();
    await expect(tab).toHaveURL(/\/inbox$/);

    // A browser that isn't signed in still hears so.
    const stranger = await (await browser.newContext(phone)).newPage();
    await stranger.goto(target);
    await expect(stranger.getByText(/^Not signed in\. Open a new sign-in link/)).toBeVisible();
  } finally {
    await browser.close();
  }
});
