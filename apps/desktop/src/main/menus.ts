// What the File menu and the tray's menu hold. Pure, so both are testable
// without Electron.

import { t } from "@loom/language";
import type { MenuItemConstructorOptions } from "electron";

export interface ShellActions {
  showWindow(): void;
  newWindow(): void;
  openInBrowser(): void;
  restartToUpdate(): void;
}

/** Menu item ids, for tests that click them. */
export const menuIds = {
  newWindow: "new-window",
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
      id: menuIds.newWindow,
      label: t("desktop.newWindow"),
      accelerator: "CmdOrCtrl+Shift+N",
      click: () => actions.newWindow(),
    },
    {
      id: menuIds.openInBrowser,
      label: t("desktop.openInBrowser"),
      accelerator: "CmdOrCtrl+Shift+B",
      click: () => actions.openInBrowser(),
    },
    ...restartToUpdate(actions, updateVersion),
    { type: "separator" },
    quit(),
  ];
}

export function trayMenu(
  actions: ShellActions,
  updateVersion: string | null,
): MenuItemConstructorOptions[] {
  return [
    { label: t("desktop.open"), click: () => actions.showWindow() },
    { label: t("desktop.openInBrowser"), click: () => actions.openInBrowser() },
    ...restartToUpdate(actions, updateVersion),
    { type: "separator" },
    quit(),
  ];
}

/** Named: Windows would call the role's own item "Exit". */
const quit = (): MenuItemConstructorOptions => ({
  id: menuIds.quit,
  label: t("desktop.quit"),
  role: "quit",
});

/** Electron's own Edit, View and Window menus, whose words are only in English there. */
export const otherMenus = (): MenuItemConstructorOptions[] => [
  {
    label: t("desktop.edit"),
    submenu: [
      { role: "undo", label: t("desktop.undo") },
      { role: "redo", label: t("desktop.redo") },
      { type: "separator" },
      { role: "cut", label: t("desktop.cut") },
      { role: "copy", label: t("desktop.copy") },
      { role: "paste", label: t("desktop.paste") },
      { role: "delete", label: t("desktop.delete") },
      { type: "separator" },
      { role: "selectAll", label: t("desktop.selectAll") },
    ],
  },
  {
    label: t("desktop.view"),
    submenu: [
      { role: "reload", label: t("desktop.reload") },
      { role: "forceReload", label: t("desktop.forceReload") },
      { role: "toggleDevTools", label: t("desktop.developerTools") },
      { type: "separator" },
      { role: "resetZoom", label: t("desktop.actualSize") },
      { role: "zoomIn", label: t("desktop.zoomIn") },
      { role: "zoomOut", label: t("desktop.zoomOut") },
      { type: "separator" },
      { role: "togglefullscreen", label: t("desktop.fullScreen") },
    ],
  },
  {
    label: t("desktop.window"),
    submenu: [
      { role: "minimize", label: t("desktop.minimize") },
      { role: "zoom", label: t("desktop.zoom") },
      { role: "close", label: t("desktop.close") },
    ],
  },
];

function restartToUpdate(
  actions: ShellActions,
  version: string | null,
): MenuItemConstructorOptions[] {
  if (!version) return [];
  return [
    {
      id: menuIds.restartToUpdate,
      label: t("desktop.restartToUpdate", { version }),
      click: () => actions.restartToUpdate(),
    },
  ];
}
