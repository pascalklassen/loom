// Loom's own windows: the first one, and each that the person opens beside it
// (docs/adr/0004-one-page-at-a-time.md). A link opens in a tab of its window, which the page
// has (apps/web/src/shell/window-tabs.ts). Closing one of several closes it; the last one
// only hides, and Loom goes on in the tray.

import { app, BrowserWindow, nativeTheme, screen } from "electron";
import { appIcon, keepInLoom, loadWithRetry, pagePreferences } from "./loom-page.ts";
import { offerTextMenu } from "./right-click.ts";
import { sayStillRunningOnce } from "./still-running-note.ts";
import { systemHasTray } from "./system-tray.ts";
import { titleBarOptions } from "./title-bar.ts";
import { besideWindow } from "./window-placing.ts";

export interface LoomWindows {
  /** Brings the window the person was in last to the front, or opens the first one: there, if a path is given. */
  show(path?: string): void;
  /** Opens another, at a place in Loom, or at Home. */
  open(address?: string): void;
  /** Whether the person is in one of them. */
  isInFront(): boolean;
}

export function loomWindows({
  origin,
  offScreen,
  quitting,
  onSettled,
}: {
  origin: () => string;
  /** The end-to-end tests keep them off the screen. */
  offScreen: boolean;
  quitting: () => boolean;
  /** A window has loaded. */
  onSettled: () => void;
}): LoomWindows {
  /** The one the person was in last is the last. */
  const windows: BrowserWindow[] = [];
  const leaves = (window: BrowserWindow) => {
    const at = windows.indexOf(window);
    if (at !== -1) windows.splice(at, 1);
  };

  const open = (address = origin()) => {
    const from = windows.at(-1);
    const window = new BrowserWindow({
      ...(from ? beside(from) : { width: 1200, height: 800 }),
      title: "Loom",
      ...titleBarOptions(nativeTheme.shouldUseDarkColors),
      // Windows takes the window's icon from the executable; Linux needs it named.
      ...(process.platform === "linux" ? { icon: appIcon() } : {}),
      ...(offScreen ? { x: -20_000, y: -20_000, show: false, skipTaskbar: true } : {}),
      webPreferences: {
        ...pagePreferences(),
        ...(offScreen ? { backgroundThrottling: false } : {}),
      },
    });
    // Shown, so it paints at full speed, but without taking the focus.
    if (offScreen) window.showInactive();
    windows.push(window);
    keepInLoom(window, origin, (place, how) => {
      if (how === "new-window") return open(place);
      const { pathname, search, hash } = new URL(place);
      const behind = how === "background-tab";
      window.webContents.send("loom:open-tab", pathname + search + hash, behind);
    });
    offerTextMenu(window);

    window.on("focus", () => {
      leaves(window);
      windows.push(window);
    });
    window.on("closed", () => leaves(window));
    window.on("close", (event) => {
      if (quitting() || windows.length > 1) return;
      event.preventDefault();
      void closeToTray(window);
    });
    loadWithRetry(window, address).then(onSettled, (error: unknown) => {
      if (!window.isDestroyed()) throw error;
    });
  };

  const show = (path?: string) => {
    const window = windows.at(-1);
    if (!window) return open(path && new URL(path, origin()).href);
    if (path !== undefined) window.webContents.send("loom:open", path);
    if (window.isMinimized()) window.restore();
    if (offScreen) return window.showInactive();
    window.show();
    window.focus();
  };

  return { show, open, isInFront: () => windows.some((window) => window.isFocused()) };
}

const beside = (window: BrowserWindow) => {
  // What a maximized one goes back to: the new one isn't maximized.
  const bounds = window.getNormalBounds();
  return besideWindow(bounds, screen.getDisplayMatching(window.getBounds()).workArea);
};

/** Hides the window and leaves Loom in the tray; quits where the system has none. */
async function closeToTray(window: BrowserWindow): Promise<void> {
  if (!(await systemHasTray())) return app.quit();
  if (window.isDestroyed()) return;
  window.hide();
  sayStillRunningOnce();
}
