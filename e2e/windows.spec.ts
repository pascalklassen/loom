// Tabs and several windows of Loom in the desktop app: a place in Loom opens in a tab by
// Ctrl+click and the middle button, in another window by Shift+click and the menus, and only the
// last window stays in the tray.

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
      treeRow(nav, "Beds").click({ modifiers: ["Shift"] }),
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
        .click({ modifiers: ["Shift"] }),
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

const tabs = (page: Page) => page.getByRole("tablist", { name: "Tabs" }).getByRole("tab");
/** The names of the tabs in their order, the one that shows in brackets. */
const tabNames = (page: Page) =>
  tabs(page).evaluateAll((all) =>
    all.map((tab) => (tab.getAttribute("aria-selected") === "true" ? `[${tab.title}]` : tab.title)),
  );

test("a link opens in a tab of its window, each with its own Back and Forward", async ({
  app,
  window,
}) => {
  const nav = await addPlainProject(window, "Garden");
  for (const title of ["Beds", "Beans"]) {
    await pickInRow(window, "Garden", "New Page");
    await expect(titleOf(window)).toBeFocused();
    await window.keyboard.type(title);
    await expect(treeRow(nav, title)).toBeVisible();
  }
  await expect.poll(() => tabNames(window)).toEqual(["[Beans]"]);

  // Behind the one that shows, whether a row or a link in a text is pressed.
  await treeRow(nav, "Beds").click({ modifiers: ["Control"] });
  await expect.poll(() => tabNames(window)).toEqual(["[Beans]", "Beds"]);
  await textOf(window).focus();
  await window.keyboard.type("See @Beds");
  await window.getByRole("option", { name: "Beds", exact: true }).waitFor();
  await window.keyboard.press("Enter");
  const link = textOf(window).getByRole("link", { name: "Beds" });
  await link.click({ modifiers: ["Control"] });
  await expect.poll(() => tabNames(window)).toEqual(["[Beans]", "Beds", "Beds"]);
  await treeRow(nav, "Garden").click({ button: "middle" });
  await expect.poll(() => tabNames(window)).toEqual(["[Beans]", "Beds", "Beds", "Garden"]);
  await expect(titleOf(window)).toHaveValue("Beans");

  await tabs(window).nth(1).click();
  await expect(titleOf(window)).toHaveValue("Beds");
  const back = window.getByRole("button", { name: "Back", exact: true });
  await expect(back).toBeDisabled();
  await treeRow(nav, "Garden").click();
  await expect(back).toBeEnabled();
  await tabs(window).nth(0).click();
  await expect(titleOf(window)).toHaveValue("Beans");
  await expect(textOf(window)).toContainText("See");

  // A reload has them all, where each was.
  await window.reload();
  await expect.poll(() => tabNames(window)).toEqual(["[Beans]", "Garden", "Beds", "Garden"]);
  await tabs(window).nth(1).click();
  await back.click();
  await expect(titleOf(window)).toHaveValue("Beds");

  // From a menu, and with Shift as well, it shows at once.
  await pickInRow(window, "Beans", "Open in new tab");
  await expect.poll(() => tabNames(window)).toEqual(["Beans", "Beds", "[Beans]", "Beds", "Garden"]);
  await treeRow(nav, "Beds").click({ modifiers: ["Control", "Shift"] });
  await expect
    .poll(() => tabNames(window))
    .toEqual(["Beans", "Beds", "Beans", "[Beds]", "Beds", "Garden"]);
  await window.keyboard.press("Control+w");
  await window.keyboard.press("Control+w");
  await expect.poll(() => tabNames(window)).toEqual(["Beans", "Beds", "Beans", "[Garden]"]);
  // All of it in the one window.
  await expect.poll(() => windows(app)).toEqual(["Garden – Loom"]);
});

test("New Window in the File menu opens Home, in a window with one tab", async ({
  app,
  window,
}) => {
  await addPlainProject(window, "Garden");
  const home = await windowFrom(app, () =>
    app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById("new-window")?.click()),
  );
  expect(new URL(home.url()).pathname).toBe("/");
  await expect.poll(() => tabNames(home)).toEqual(["[Home]"]);
});
