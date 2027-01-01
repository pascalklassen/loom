// Tracer-bullet journeys: the window is served by its own server and holds no
// secret, survives that server's crash, says when the connection is lost, and
// "Open in browser" signs a browser in to the same Loom.

import { chromium, type Page, type WebSocketRoute } from "@playwright/test";
import {
  appearance,
  expect,
  openBrowserTab,
  openSettings,
  serverPid,
  sidebar,
  signedIn,
  test,
} from "./fixtures.ts";

const html = (page: Page) => page.locator("html");
const lostWords = "Connection lost, trying again…";

test("the window holds no Node and no secret", async ({ window }) => {
  await sidebar(window);
  const exposed = await window.evaluate(() => {
    const page = globalThis as { loomHost?: object; require?: unknown; process?: unknown };
    return {
      hostKeys: Object.keys(page.loomHost ?? {}),
      require: typeof page.require,
      process: typeof page.process,
      // The session cookie is HttpOnly, so page scripts never see it.
      cookie: (globalThis as unknown as { document: { cookie: string } }).document.cookie,
    };
  });
  expect(exposed).toEqual({
    hostKeys: [
      "capabilities",
      "pickFolder",
      "pathForFile",
      "showAppMenu",
      "setTitleBar",
      "startsAtSignIn",
      "setStartsAtSignIn",
      "quickNoteShortcut",
      "setQuickNoteShortcut",
      "quickNotePainted",
      "closeQuickNote",
      "onOpen",
      "onOpenTab",
      "print",
      "savePdf",
      "openPdf",
      "systemPresence",
      "onSystemPresenceChange",
    ],
    require: "undefined",
    process: "undefined",
    cookie: "",
  });
});

test("a crashed server comes back, and the window follows it again", async ({ app, window }) => {
  await openSettings(window);
  expect(new URL(window.url()).hostname).toBe("127.0.0.1");
  // Settled on one side, so the change below shows.
  await appearance(window, "Light").click();
  await expect(html(window)).toHaveClass(/\blight\b/);
  // SIGKILL: a crash. On POSIX the default SIGTERM is a clean stop.
  const crashed = await serverPid(app);
  process.kill(crashed, "SIGKILL");
  await expect
    .poll(() => serverPid(app).catch(() => crashed), { timeout: 15_000 })
    .not.toBe(crashed);

  // What another client changes now reaches the window, which was never reloaded.
  const { browser, tab } = await openBrowserTab(app);
  try {
    await openSettings(tab);
    await appearance(tab, "Dark").click();
    await expect(html(window)).toHaveClass(/\bdark\b/, { timeout: 15_000 });
    await expect(window.getByText(lostWords)).toBeHidden();
  } finally {
    await browser.close();
  }
});

test("a lost connection shows after three seconds, and goes when it is back", async ({
  window,
}) => {
  await sidebar(window);
  let reachable = true;
  const open: WebSocketRoute[] = [];
  await window.routeWebSocket(/\/ws$/, async (socket) => {
    if (!reachable) return socket.close();
    open.push(socket);
    socket.connectToServer();
  });
  // Only a socket opened from now on goes through the route.
  await window.reload();
  await sidebar(window);
  await expect.poll(() => open.length).toBeGreaterThan(0);

  const lost = window.getByText(lostWords);
  reachable = false;
  const lostAt = Date.now();
  for (const socket of open) await socket.close();
  await expect(lost).toBeVisible();
  expect(Date.now() - lostAt).toBeGreaterThan(2_500);
  reachable = true;
  await expect(lost).toBeHidden({ timeout: 10_000 });
});

test("a connection that goes silent without closing is noticed within half a minute", async ({
  window,
}) => {
  test.setTimeout(90_000);
  await sidebar(window);
  // As on a network that drops what is sent: nothing arrives any more, and nobody says so.
  let reachable = true;
  let opened = 0;
  await window.routeWebSocket(/\/ws$/, async (socket) => {
    if (!reachable) return socket.close();
    opened += 1;
    const server = socket.connectToServer();
    socket.onMessage((message) => reachable && server.send(message));
    server.onMessage((message) => reachable && socket.send(message));
  });
  await window.reload();
  await sidebar(window);
  const lost = window.getByText(lostWords);
  reachable = false;
  await expect(lost).toBeVisible({ timeout: 35_000 });
  const before = opened;
  reachable = true;
  await expect(lost).toBeHidden({ timeout: 10_000 });
  expect(opened).toBe(before + 1);
});

test("a browser that goes offline says so at once", async ({ app, window }) => {
  await sidebar(window);
  const { browser, tab } = await openBrowserTab(app);
  try {
    await sidebar(tab);
    await tab.context().setOffline(true);
    await expect(tab.getByText(lostWords)).toBeVisible();
    await tab.context().setOffline(false);
    await expect(tab.getByText(lostWords)).toBeHidden({ timeout: 10_000 });
  } finally {
    await browser.close();
  }
});

test("Open in browser signs a browser in to the same Loom, once", async ({ app, window }) => {
  await sidebar(window);
  // Stand in for the default browser: record the URL main hands to the OS.
  await app.evaluate(({ shell }) => {
    const opened: string[] = [];
    (globalThis as { opened?: string[] }).opened = opened;
    shell.openExternal = async (url) => void opened.push(url);
  });
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()?.getMenuItemById("open-in-browser")?.click(),
  );
  await expect
    .poll(() => app.evaluate(() => (globalThis as { opened?: string[] }).opened?.length))
    .toBe(1);
  const url = await app.evaluate(() => (globalThis as { opened?: string[] }).opened?.[0] ?? "");
  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/login#[\w-]{22}$/);

  const browser = await chromium.launch();
  try {
    const tab = await (await browser.newContext()).newPage();
    await tab.goto(url);
    await signedIn(tab);
    // It is live there too: what the window changes shows.
    await openSettings(window);
    for (const [name, side] of [
      ["Dark", /\bdark\b/],
      ["Light", /\blight\b/],
    ] as const) {
      await appearance(window, name).click();
      await expect(html(tab)).toHaveClass(side);
    }

    const again = await (await browser.newContext()).newPage();
    await again.goto(url);
    await expect(again.locator("#status")).toHaveText(/already used or has expired/);
  } finally {
    await browser.close();
  }
});
