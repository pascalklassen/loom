// The right-click menu of text in the desktop window. A test can't press an item of a menu
// the system draws, so the menu is caught as it opens and its items are clicked by name.
// Corrections aren't in here: Electron would fetch the dictionaries first.

import type { ElectronApplication, Page } from "@playwright/test";
import { addPlainProject, expect, pickInRow, test } from "./fixtures.ts";

const titleOf = (page: Page) => page.getByRole("textbox", { name: "Page title" });
const textOf = (page: Page) => page.getByRole("textbox", { name: "Text" });

/** From now on a menu is kept instead of shown. */
const catchMenus = (app: ElectronApplication) =>
  app.evaluate(({ Menu }) => {
    const build = Menu.buildFromTemplate;
    Menu.buildFromTemplate = (items) => {
      const menu = build(items);
      menu.popup = () => void Object.assign(globalThis, { opened: menu });
      return menu;
    };
  });

/** Clicks an item of the menu that a right-click just opened. */
async function choose(app: ElectronApplication, label: string): Promise<void> {
  const clicked = () =>
    app.evaluate((_electron, name) => {
      const at = globalThis as { opened?: Electron.Menu };
      const item = at.opened?.items.find((one) => one.label === name && one.enabled);
      if (!item) return false;
      delete at.opened;
      item.click();
      return true;
    }, label);
  await expect.poll(clicked).toBe(true);
}

test("text is cut and pasted by the mouse alone", async ({ app, window }) => {
  await catchMenus(app);
  await addPlainProject(window, "Garden");
  await pickInRow(window, "Garden", "New Page");
  await expect(titleOf(window)).toBeFocused();
  await window.keyboard.type("Beds\nBeans");
  await expect(textOf(window)).toHaveText("Beans");

  await textOf(window).getByText("Beans").dblclick();
  await textOf(window).getByText("Beans").click({ button: "right" });
  await choose(app, "Cut");
  await expect(textOf(window)).toHaveText("");

  await textOf(window).locator("p").click({ button: "right" });
  await choose(app, "Paste");
  await textOf(window).locator("p").click({ button: "right" });
  await choose(app, "Paste as Plain Text");
  await expect(textOf(window)).toHaveText("BeansBeans");
});
