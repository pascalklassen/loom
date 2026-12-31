// Several windows of Loom in the desktop app: a place in Loom opens in another by
// Ctrl+click, the middle button and the menus, and only the last one stays in the tray.

import type { ElectronApplication, Page } from "@playwright/test";
import {
  addPlainProject,
  desktopWindow,
  expect,
  launchApp,
  pickInRow,
  sidebar,
  test,
  treeRow,
} from "./fixtures.ts";

const titleOf = (page: Page) => page.getByRole("textbox", { name: "Page title" });
const textOf = (page: Page) => page.getByRole("textbox", { name: "Text" });

/** The windows by their names on the taskbar, and whether they show. */
const windows = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .map((window) => `${window.getTitle()}${window.isVisible() ? "" : " (hidden)"}`)
      .toSorted(),
  );

/** The window that `act` opens, once Loom shows in it. */
async function windowFrom(app: ElectronApplication, act: () => Promise<unknown>): Promise<Page> {
  const [opened] = await Promise.all([app.waitForEvent("window"), act()]);
  await sidebar(opened);
  return opened;
}

const close = (app: ElectronApplication, title: string) =>
  app.evaluate(
    ({ BrowserWindow }, name) =>
      BrowserWindow.getAllWindows()
        .find((window) => window.getTitle() === name)!
        .close(),
    title,
  );

test("a Page opens in a window of its own beside the one it was opened from", async ({
  userData,
}) => {
  const app = await launchApp(userData, { env: { LOOM_E2E_TRAY: "1" } });
  try {
    const first = await desktopWindow(app);
    await expect.poll(() => windows(app)).toEqual(["Loom"]);
    const nav = await addPlainProject(first, "Garden");
    for (const title of ["Beds", "Beans"]) {
      await pickInRow(first, "Garden", "New Page");
      await expect(titleOf(first)).toBeFocused();
      await first.keyboard.type(title);
      await expect(treeRow(nav, title)).toBeVisible();
    }

    const second = await windowFrom(app, () =>
      treeRow(nav, "Beds").click({ modifiers: ["Control"] }),
    );
    await expect(titleOf(second)).toHaveValue("Beds");
    // The first stays where it was.
    await expect(titleOf(first)).toHaveValue("Beans");
    await expect.poll(() => windows(app)).toEqual(["Beans – Loom", "Beds – Loom"]);

    // What is written in one is in the other, and a link in a text opens like a row.
    await textOf(first).focus();
    await first.keyboard.type("See @Beds");
    await first.getByRole("option", { name: "Beds", exact: true }).waitFor();
    await first.keyboard.press("Enter");
    const third = await windowFrom(app, () =>
      textOf(first)
        .getByRole("link", { name: "Beds" })
        .click({ modifiers: ["Control"] }),
    );
    await textOf(third).focus();
    await third.keyboard.type("Beans by the fence");
    await expect(textOf(second)).toHaveText("Beans by the fence");

    const fourth = await windowFrom(app, () => pickInRow(first, "Beans", "Open in new window"));
    await expect(textOf(fourth)).toContainText("See");

    await close(app, "Beds – Loom");
    await expect.poll(() => windows(app)).toEqual(["Beans – Loom", "Beans – Loom", "Beds – Loom"]);
    for (const title of ["Beds – Loom", "Beans – Loom"]) await close(app, title);
    // The last one stays in the tray, as when there was only one.
    await expect.poll(() => windows(app)).toEqual(["Beans – Loom"]);
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false });
    });
    await close(app, "Beans – Loom");
    await expect.poll(() => windows(app)).toEqual(["Beans – Loom (hidden)"]);
  } finally {
    await app.close();
  }
});

test("New Window in the File menu opens Home, and the middle button a Page", async ({
  app,
  window,
}) => {
  const nav = await addPlainProject(window, "Garden");
  const home = await windowFrom(app, () =>
    app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById("new-window")?.click()),
  );
  expect(new URL(home.url()).pathname).toBe("/");
  const project = await windowFrom(app, () => treeRow(nav, "Garden").click({ button: "middle" }));
  await expect(project.getByRole("heading", { level: 1, name: "Garden" })).toBeVisible();
});
