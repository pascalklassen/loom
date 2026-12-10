// The tray and the application menu. Styling, including a real icon, waits
// for later phases; this is the minimum that carries "Open in browser".

import { Menu, nativeImage, Tray, type MenuItemConstructorOptions } from "electron";

export interface ShellActions {
  showWindow(): void;
  openInBrowser(): void;
  restartToUpdate(): void;
}

export interface ShellUi {
  readonly tray: Tray;
  /** Shows "Restart to update" for `version`, or hides it with null. */
  setUpdateReady(version: string | null): void;
}

/** Menu item ids, for tests that click them. */
export const menuIds = {
  openInBrowser: "open-in-browser",
  restartToUpdate: "restart-to-update",
} as const;

export function installShellUi(actions: ShellActions): ShellUi {
  const openInBrowser: MenuItemConstructorOptions = {
    id: menuIds.openInBrowser,
    label: "Open in Browser",
    accelerator: "CmdOrCtrl+Shift+B",
    click: () => actions.openInBrowser(),
  };

  let updateVersion: string | null = null;
  const restartToUpdate = (): MenuItemConstructorOptions[] =>
    updateVersion
      ? [
          {
            id: menuIds.restartToUpdate,
            label: `Restart to Update to ${updateVersion}`,
            click: () => actions.restartToUpdate(),
          },
        ]
      : [];
  const buildAppMenu = () =>
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: "&File",
          submenu: [openInBrowser, ...restartToUpdate(), { type: "separator" }, { role: "quit" }],
        },
        { role: "editMenu" },
        { role: "viewMenu" },
        { role: "windowMenu" },
      ]),
    );
  buildAppMenu();

  const tray = new Tray(placeholderIcon());
  tray.setToolTip("Loom");
  const buildTrayMenu = () =>
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: "Show Loom", click: () => actions.showWindow() },
        { ...openInBrowser, id: undefined, accelerator: undefined },
        ...restartToUpdate().map((item) => ({ ...item, id: undefined })),
        { type: "separator" },
        { role: "quit" },
      ]),
    );
  buildTrayMenu();
  // Linux's AppIndicator trays send no click, and GNOME shows no tray at all,
  // so every action is also in the tray's menu and the File menu.
  tray.on("click", () => actions.showWindow());
  return {
    tray,
    setUpdateReady: (version) => {
      if (version === updateVersion) return;
      updateVersion = version;
      buildAppMenu();
      buildTrayMenu();
    },
  };
}

/** A plain 16×16 square until the app has an icon. */
function placeholderIcon(): Electron.NativeImage {
  const size = 16;
  const pixels = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i += 1) pixels.writeUInt32LE(0xff5b4bd6, i * 4); // BGRA
  return nativeImage.createFromBitmap(pixels, { width: size, height: size });
}
