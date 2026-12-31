// Loom goes on in the tray when its window is closed (ticket #99): agents
// finish and the phone still reaches it. LOOM_E2E_TRAY says whether the system
// has a tray, so these run the same on a runner without a desktop.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication } from "@playwright/test";
import {
  desktopWindow,
  expect,
  launchApp,
  openSettings,
  serverPid,
  sidebar,
  startAgain,
  test,
} from "./fixtures.ts";

const withTray = { LOOM_E2E_TRAY: "1" };
const inTray = "--in-tray";

/** How many windows the app has, and how many of them show. */
const windows = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => {
    const all = BrowserWindow.getAllWindows();
    return { open: all.length, shown: all.filter((window) => window.isVisible()).length };
  });

/** Closes the window as its own button does. */
const closeWindow = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());

/** Records the messages Loom would show instead of showing them; read them with `messages`. */
const recordMessages = (app: ElectronApplication) =>
  app.evaluate(({ dialog }) => {
    const shown: string[] = [];
    (globalThis as { shown?: string[] }).shown = shown;
    dialog.showMessageBox = (async (options: { message: string }) => {
      shown.push(options.message);
      return { response: 0, checkboxChecked: false };
    }) as typeof dialog.showMessageBox;
  });
const messages = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as { shown?: string[] }).shown ?? []);

interface Answer {
  id: string;
  property: { id: string };
}

/** Makes a row that is reminded of in the next minute, or the one after; answers where it is. */
async function dueSoon(now: number): Promise<string> {
  // It runs in the page, which has nothing of this file.
  /* oxlint-disable unicorn/consistent-function-scoping */
  const call = async (name: string, input: unknown): Promise<Answer> => {
    const response = await fetch(`/rpc/${name}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ json: input }),
    });
    return ((await response.json()) as { json: Answer }).json;
  };
  const two = (part: number) => String(part).padStart(2, "0");
  /* oxlint-enable unicorn/consistent-function-scoping */
  const project = await call("project/add", { name: "House" });
  const place = { projectId: project.id, workspaceId: null };
  const { id: databaseId } = await call("page/create", {
    ...place,
    parentId: null,
    title: "Loans",
    database: true,
  });
  const { property } = await call("database/addProperty", {
    databaseId,
    name: "Due",
    type: "date",
  });
  const due = new Date(now + 60_000);
  const day = `${due.getFullYear()}-${two(due.getMonth() + 1)}-${two(due.getDate())}`;
  const row = await call("page/create", {
    ...place,
    parentId: databaseId,
    title: "Return the books",
    values: { [property.id]: day },
  });
  await call("database/changeProperty", {
    databaseId,
    propertyId: property.id,
    remind: [{ before: 0, at: `${two(due.getHours())}:${two(due.getMinutes())}` }],
  });
  return `/pages/${row.id}`;
}

/** Whether the process `pid` is still there. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test("a reminder is the system's notification while the window is closed, and leads to its row", async ({
  userData,
}) => {
  // Reminders go by the minute, and the app by the computer's clock.
  test.setTimeout(120_000);
  const app = await launchApp(userData, { env: withTray });
  try {
    const window = await desktopWindow(app);
    await sidebar(window);
    await recordMessages(app);
    // What the system would show is recorded, and clicked by the test.
    await app.evaluate(({ Notification }) => {
      const kept = globalThis as { notified?: Electron.Notification[] };
      kept.notified = [];
      Notification.isSupported = () => true;
      Notification.prototype.show = function show(this: Electron.Notification) {
        kept.notified!.push(this);
      };
    });
    const notified = () =>
      app.evaluate(() =>
        (globalThis as { notified?: Electron.Notification[] }).notified!.map(({ title }) => title),
      );
    await closeWindow(app);
    await expect.poll(() => windows(app)).toEqual({ open: 1, shown: 0 });

    // Due in the next minute, by the computer's clock.
    const path = await window.evaluate(dueSoon, Date.now());
    await expect.poll(notified, { timeout: 90_000 }).toEqual(["Today: Return the books"]);
    await app.evaluate(() =>
      (globalThis as { notified?: Electron.Notification[] }).notified![0]!.emit("click"),
    );
    await expect.poll(() => windows(app)).toEqual({ open: 1, shown: 1 });
    await expect.poll(() => new URL(window.url()).pathname).toBe(path);
    await expect(window.getByRole("button", { name: "Dismiss" })).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test("closing the window keeps Loom running, and starting it again brings the window back", async ({
  userData,
}) => {
  const app = await launchApp(userData, { env: withTray });
  try {
    const window = await desktopWindow(app);
    await sidebar(window);
    await recordMessages(app);

    await closeWindow(app);
    await expect.poll(() => windows(app)).toEqual({ open: 1, shown: 0 });
    // The first time, Loom says where it went.
    await expect.poll(() => messages(app)).toEqual(["Loom is still running"]);
    const pid = await serverPid(app);
    expect(alive(pid)).toBe(true);

    await startAgain(userData);
    await expect.poll(() => windows(app)).toEqual({ open: 1, shown: 1 });
    await closeWindow(app);
    await expect.poll(() => windows(app)).toEqual({ open: 1, shown: 0 });
    expect(await messages(app)).toHaveLength(1);

    const ended = app.waitForEvent("close");
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById("quit")?.click());
    await ended;
    await expect.poll(() => alive(pid)).toBe(false);
  } finally {
    await app.close().catch(() => {});
  }

  // Told once is told for good.
  const next = await launchApp(userData, { env: withTray });
  try {
    await desktopWindow(next);
    await recordMessages(next);
    await closeWindow(next);
    await expect.poll(() => windows(next)).toEqual({ open: 1, shown: 0 });
    expect(await messages(next)).toEqual([]);
  } finally {
    await next.close();
  }
});

test("on a system without a tray, closing the window quits", async ({ userData }) => {
  const app = await launchApp(userData, { env: { LOOM_E2E_TRAY: "0" } });
  await desktopWindow(app);
  const pid = await serverPid(app);
  const ended = app.waitForEvent("close");
  await closeWindow(app);
  await ended;
  await expect.poll(() => alive(pid)).toBe(false);
});

test("at sign-in Loom starts in the tray, and starting it opens the window", async ({
  userData,
}) => {
  const app = await launchApp(userData, { args: [inTray], env: withTray });
  try {
    await expect.poll(() => serverPid(app).catch(() => 0)).toBeGreaterThan(0);
    // A second start at sign-in changes nothing.
    await startAgain(userData, [inTray]);
    expect(await windows(app)).toEqual({ open: 0, shown: 0 });

    await startAgain(userData);
    const window = await desktopWindow(app);
    await sidebar(window);
    expect(await windows(app)).toEqual({ open: 1, shown: 1 });
  } finally {
    await app.close();
  }
});

test("at sign-in on a system without a tray, the window opens", async ({ userData }) => {
  const app = await launchApp(userData, { args: [inTray], env: { LOOM_E2E_TRAY: "0" } });
  try {
    await desktopWindow(app);
    expect(await windows(app)).toEqual({ open: 1, shown: 1 });
  } finally {
    await app.close();
  }
});

test("signing out of the computer ends Loom from the tray", async ({ userData }) => {
  const app = await launchApp(userData, { args: [inTray], env: withTray });
  try {
    await expect.poll(() => serverPid(app).catch(() => 0)).toBeGreaterThan(0);
    expect(await windows(app)).toEqual({ open: 0, shown: 0 });
    const pid = await serverPid(app);
    if (process.platform === "win32") {
      // Windows tells windows, not processes, also those that don't show. It
      // then ends the app itself, which nothing here can stand in for.
      await app.evaluate(({ BaseWindow }) => {
        for (const window of BaseWindow.getAllWindows()) window.emit("session-end");
      });
    } else {
      const ended = app.waitForEvent("close");
      process.kill(app.process().pid!, "SIGTERM");
      await ended;
    }
    await expect.poll(() => alive(pid)).toBe(false);
  } finally {
    await app.close().catch(() => {});
  }
});

test("Start Loom when I sign in is a switch in Settings, off at first", async ({ userData }) => {
  test.skip(process.platform !== "linux", "It would change the real sign-in of the computer");
  const config = join(userData, "config");
  const entry = join(config, "autostart", "loom.desktop");
  const env = { ...withTray, XDG_CONFIG_HOME: config };
  const app = await launchApp(userData, { env });
  try {
    const window = await desktopWindow(app);
    await openSettings(window);
    const toggle = window.getByRole("switch", { name: "Start Loom when I sign in" });
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(existsSync(entry)).toBe(false);

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await expect.poll(() => existsSync(entry)).toBe(true);
    expect(readFileSync(entry, "utf8")).toMatch(/^Exec=.* "?--in-tray"?$/m);
    await window.reload();
    await expect(toggle).toHaveAttribute("aria-checked", "true");

    await toggle.click();
    await expect.poll(() => existsSync(entry)).toBe(false);
    await expect(toggle).toHaveAttribute("aria-checked", "false");
  } finally {
    await app.close();
  }
});
