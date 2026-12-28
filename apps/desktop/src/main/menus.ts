// What the File menu and the tray's menu hold. Pure, so both are testable
// without Electron.

import type { MenuItemConstructorOptions } from "electron";

export interface ShellActions {
  showWindow(): void;
  openInBrowser(): void;
  restartToUpdate(): void;
}

/** Menu item ids, for tests that click them. */
export const menuIds = {
  openInBrowser: "open-in-browser",
  restartToUpdate: "restart-to-update",
  quit: "quit",
} as const;

/** The File menu; `updateVersion` is a version ready to install, or null. */
export function fileMenu(
  actions: ShellActions,
  updateVersion: string | null,
): MenuItemConstructorOptions[] {
  return [
    {
      id: menuIds.openInBrowser,
      label: "Open in Browser",
      accelerator: "CmdOrCtrl+Shift+B",
      click: () => actions.openInBrowser(),
    },
    ...restartToUpdate(actions, updateVersion),
    { type: "separator" },
    quit,
  ];
}

export function trayMenu(
  actions: ShellActions,
  updateVersion: string | null,
): MenuItemConstructorOptions[] {
  return [
    { label: "Open Loom", click: () => actions.showWindow() },
    { label: "Open in Browser", click: () => actions.openInBrowser() },
    ...restartToUpdate(actions, updateVersion),
    { type: "separator" },
    quit,
  ];
}

/** Named: Windows would call the role's own item "Exit". */
const quit: MenuItemConstructorOptions = { id: menuIds.quit, label: "Quit", role: "quit" };

function restartToUpdate(
  actions: ShellActions,
  version: string | null,
): MenuItemConstructorOptions[] {
  if (!version) return [];
  return [
    {
      id: menuIds.restartToUpdate,
      label: `Restart to Update to ${version}`,
      click: () => actions.restartToUpdate(),
    },
  ];
}
