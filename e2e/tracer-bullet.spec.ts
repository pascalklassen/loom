// Tracer-bullet journeys: the window shows live ticks (the Doctor tab's live updates),
// survives a server crash, and "Open in browser" signs a browser in to the same page.

import { chromium } from "@playwright/test";
import { expect, openTicks, serverPid, test, tickCount } from "./fixtures.ts";

test("the window shows the server's health and ticks that advance", async ({ window }) => {
  await expect(window.getByTestId("health")).toHaveText(/ok/);
  await openTicks(window);
  const first = await tickCount(window);
  await expect.poll(() => tickCount(window), { timeout: 5000 }).toBeGreaterThan(first);
  expect(new URL(window.url()).hostname).toBe("127.0.0.1");
});

test("the window holds no Node and no secret", async ({ window }) => {
  await expect(window.getByTestId("health")).toHaveText(/ok/);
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
      "systemPresence",
      "onSystemPresenceChange",
    ],
    require: "undefined",
    process: "undefined",
    cookie: "",
  });
});

test("a crashed server comes back and the window reconnects", async ({ app, window }) => {
  await openTicks(window);
  await expect.poll(() => tickCount(window)).toBeGreaterThan(0);
  // SIGKILL: a crash. On POSIX the default SIGTERM is a clean stop.
  process.kill(await serverPid(app), "SIGKILL");
  await expect(window.getByTestId("live-status")).toHaveText("reconnecting…");
  await expect(window.getByTestId("live-status")).toHaveText("live", { timeout: 15_000 });
  const resumed = await tickCount(window);
  await expect.poll(() => tickCount(window), { timeout: 5000 }).toBeGreaterThan(resumed);
});

test("Open in browser signs a browser in to the same ticking page, once", async ({
  app,
  window,
}) => {
  await expect(window.getByTestId("health")).toHaveText(/ok/);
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
    await tab.waitForURL((u) => u.pathname === "/");
    await expect(tab.getByTestId("health")).toHaveText(/ok/);
    await openTicks(tab);
    const first = await tickCount(tab);
    await expect.poll(() => tickCount(tab), { timeout: 5000 }).toBeGreaterThan(first);

    const again = await (await browser.newContext()).newPage();
    await again.goto(url);
    await expect(again.locator("#status")).toHaveText(/already used or has expired/);
  } finally {
    await browser.close();
  }
});
