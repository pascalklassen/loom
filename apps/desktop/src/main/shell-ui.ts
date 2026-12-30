// The tray and the application menu (their items: menus.ts).

import { join } from "node:path";
import { t } from "@loom/language";
import { app, Menu, Tray } from "electron";
import { fileMenu, otherMenus, trayMenu, type ShellActions } from "./menus.ts";

export interface ShellUi {
  readonly tray: Tray;
  /** Shows "Restart to update" for `version`, or hides it with null. */
  setUpdateReady(version: string | null): void;
  /** Writes the menus anew, in the language that is spoken now. */
  say(): void;
}

export function installShellUi(actions: ShellActions): ShellUi {
  let updateVersion: string | null = null;
  const buildAppMenu = () =>
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { label: t("desktop.file"), submenu: fileMenu(actions, updateVersion) },
        ...otherMenus(),
      ]),
    );
  buildAppMenu();

  const tray = new Tray(trayIcon());
  tray.setToolTip("Loom");
  const buildTrayMenu = () =>
    tray.setContextMenu(Menu.buildFromTemplate(trayMenu(actions, updateVersion)));
  buildTrayMenu();
  const say = () => {
    buildAppMenu();
    buildTrayMenu();
  };
  // Linux's AppIndicator trays send no click, and GNOME shows no tray at all,
  // so every action is also in the tray's menu and the File menu.
  tray.on("click", () => actions.showWindow());
  return {
    tray,
    setUpdateReady: (version) => {
      if (version === updateVersion) return;
      updateVersion = version;
      say();
    },
    say,
  };
}

/**
 * The tray's icon: the app's, redrawn for a few pixels (resources/tray/tray.svg),
 * white on its own blue so it reads on a light and a dark taskbar. Windows
 * picks the size for the screen's scale from the .ico; Linux panels scale the
 * .png themselves.
 */
function trayIcon(): string {
  const folder = app.isPackaged
    ? join(process.resourcesPath, "tray")
    : join(import.meta.dirname, "..", "..", "resources", "tray");
  return join(folder, process.platform === "win32" ? "tray.ico" : "tray.png");
}
