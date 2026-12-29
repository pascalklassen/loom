// The Quick note box as a small window, which a shortcut opens from any program (ticket
// #101). No test can press a key outside Loom, so the system's side of it is stood in
// for from the moment that Loom's window shows; docs/quick-note-window.md says what was
// tried by hand.

import type { ElectronApplication } from "@playwright/test";
import {
  desktopWindow,
  expect,
  launchApp,
  newProject,
  openBrowserTab,
  openSettings,
  sidebar,
  test,
  treeRow,
} from "./fixtures.ts";

const withTray = { LOOM_E2E_TRAY: "1" };
interface System {
  held: Record<string, () => void>;
  others: string[];
}

/** A system on which another program has the shortcuts `others`. */
const standIn = (app: ElectronApplication, others: string[]) =>
  app.evaluate(({ globalShortcut }, taken) => {
    globalShortcut.unregisterAll();
    const system: System = { held: {}, others: taken };
    Object.assign(globalThis, { system });
    globalShortcut.isRegistered = (keys) => keys in system.held;
    globalShortcut.unregister = (keys) => void delete system.held[keys];
    globalShortcut.register = (keys, pressed) => {
      if (keys in system.held || system.others.includes(keys)) return false;
      system.held[keys] = pressed;
      return true;
    };
  }, others);

/** Presses a shortcut in another program; false when Loom doesn't have it. */
const press = (app: ElectronApplication, keys: string) =>
  app.evaluate((_electron, pressed) => {
    const { held } = (globalThis as unknown as { system: System }).system;
    held[pressed]?.();
    return pressed in held;
  }, keys);

/** The titles of the windows that show. */
const shown = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .filter((window) => window.isVisible())
      .map((window) => window.getTitle()),
  );

test("a shortcut opens the box from any program, also with Loom in the tray", async ({
  userData,
}) => {
  const app = await launchApp(userData, { env: withTray });
  try {
    const window = await desktopWindow(app);
    const dialog = await newProject(window);
    await dialog.getByRole("textbox", { name: "What is the Project called?" }).fill("Garden");
    await dialog.getByRole("button", { name: "Create Project" }).click();
    await dialog.waitFor({ state: "hidden" });
    await standIn(app, ["CommandOrControl+Alt+N"]);

    // Another program has the first one, so another is picked.
    await openSettings(window);
    const keys = window.getByRole("listitem").filter({ hasText: "Quick note, from any program" });
    await expect(keys.getByRole("status")).toContainText("Another program has Ctrl+Alt+N");
    await keys.getByRole("button", { name: /^Change/ }).click();
    await window.keyboard.press("Control+Alt+Shift+J");
    await expect(keys.getByTestId("shortcut-quick-note")).toHaveText("Ctrl+Alt+Shift+J");
    await expect(keys.getByRole("status")).toBeHidden();

    await app.evaluate(({ BrowserWindow, dialog: system }) => {
      system.showMessageBox = async () => ({ response: 0, checkboxChecked: false });
      BrowserWindow.getAllWindows()[0]?.close();
    });
    await expect.poll(() => shown(app)).toEqual([]);

    const opens = app.waitForEvent("window");
    expect(await press(app, "CommandOrControl+Alt+Shift+J")).toBe(true);
    const quick = await opens;
    await expect.poll(() => shown(app)).toEqual(["Quick note"]);
    const field = quick.getByRole("textbox", { name: "Note" });
    await field.fill("Ask the landlord about the shed");
    await field.press("Escape");
    await expect.poll(() => shown(app)).toEqual([]);

    // The words are still there, and the first one asks where it goes.
    await press(app, "CommandOrControl+Alt+Shift+J");
    await expect.poll(() => shown(app)).toEqual(["Quick note"]);
    await expect(field).toHaveValue("Ask the landlord about the shed");
    await field.press("ControlOrMeta+Enter");
    await quick.getByRole("button", { name: "Garden" }).click();
    await expect.poll(() => shown(app)).toEqual([]);
    await expect(field).toHaveValue("");

    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((each) => each.getTitle() === "Loom")
        ?.showInactive(),
    );
    await (await sidebar(window)).getByRole("link", { name: "Today", exact: true }).click();
    await expect(
      window.getByRole("main").getByRole("textbox", { name: "Text", exact: true }),
    ).toHaveText(/^\d\d:\d\d Ask the landlord about the shed$/);

    // The first Database for Tasks is offered at the next press, though the box was ready before.
    await (await sidebar(window)).getByRole("button", { name: "New", exact: true }).click();
    await window.getByRole("menuitem", { name: "Database" }).click();
    const title = window.getByRole("textbox", { name: "Page title" });
    await expect(title).toHaveValue("");
    await title.fill("Jobs");
    await expect(treeRow(await sidebar(window), "Jobs")).toBeVisible();
    const main = window.getByRole("main");
    await main.getByRole("button", { name: "Add a Property" }).click();
    await window.keyboard.type("State");
    await window
      .getByRole("dialog")
      .getByRole("button", { name: /^Status/ })
      .click();
    await window.getByRole("dialog", { name: "Property", exact: true }).press("Escape");
    await press(app, "CommandOrControl+Alt+Shift+J");
    await quick.getByRole("button", { name: "Task" }).click();
    await quick.getByRole("textbox", { name: "Task" }).fill("Mend the fence");
    await expect(quick.getByRole("button", { name: "Database: Garden › Jobs" })).toBeVisible();
    await quick.getByRole("textbox", { name: "Task" }).press("ControlOrMeta+Enter");
    await expect(main.getByRole("link", { name: "Mend the fence" })).toBeVisible();
  } finally {
    await app.close();
  }

  // What was picked is asked for again at the next start.
  const next = await launchApp(userData, { env: withTray });
  try {
    const window = await desktopWindow(next);
    await openSettings(window);
    await expect(window.getByTestId("shortcut-quick-note")).toHaveText("Ctrl+Alt+Shift+J");
  } finally {
    await next.close();
  }
});

test("a browser isn't offered it", async ({ app, window }) => {
  await sidebar(window);
  const { browser, tab } = await openBrowserTab(app);
  try {
    await openSettings(tab);
    await expect(tab.getByRole("list", { name: "Keyboard shortcuts" })).toBeVisible();
    await expect(tab.getByText("Quick note, from any program")).toBeHidden();
  } finally {
    await browser.close();
  }
});
