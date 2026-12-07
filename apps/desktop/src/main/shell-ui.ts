// The tray and the application menu. Styling, including a real icon, waits
// for later phases; this is the minimum that carries "Open in browser".

import { Menu, nativeImage, Tray, type MenuItemConstructorOptions } from "electron";

export interface ShellActions {
  showWindow(): void;
  openInBrowser(): void;
}

/** Menu item ids, for tests that click them. */
export const menuIds = { openInBrowser: "open-in-browser" } as const;

export function installShellUi(actions: ShellActions): Tray {
  const openInBrowser: MenuItemConstructorOptions = {
    id: menuIds.openInBrowser,
    label: "Open in Browser",
    accelerator: "CmdOrCtrl+Shift+B",
    click: () => actions.openInBrowser(),
  };

  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { label: "&File", submenu: [openInBrowser, { type: "separator" }, { role: "quit" }] },
      { role: "editMenu" },
      { role: "viewMenu" },
      { role: "windowMenu" },
    ]),
  );

  const tray = new Tray(placeholderIcon());
  tray.setToolTip("Loom");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Show Loom", click: () => actions.showWindow() },
      { ...openInBrowser, id: undefined, accelerator: undefined },
      { type: "separator" },
      { role: "quit" },
    ]),
  );
  tray.on("click", () => actions.showWindow());
  return tray;
}

/** A plain 16×16 square until the app has an icon. */
function placeholderIcon(): Electron.NativeImage {
  const size = 16;
  const pixels = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i += 1) pixels.writeUInt32LE(0xff5b4bd6, i * 4); // BGRA
  return nativeImage.createFromBitmap(pixels, { width: size, height: size });
}
