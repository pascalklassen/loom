// A window that shows a page of Loom's: what the page may do, where it may go, and how
// it is loaded.

import { join } from "node:path";
import {
  app,
  shell,
  type BrowserWindow,
  type HandlerDetails,
  type Session,
  type WebPreferences,
} from "electron";
import { isPlace, mayHave, mayNavigate, opensExternally, opensInLoom } from "./navigation.ts";

export function pagePreferences(): WebPreferences {
  return {
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    preload: join(import.meta.dirname, "../preload/index.cjs"),
  };
}

/**
 * The window stays on the server's origin. A place in Loom that a link asks to open beside
 * the page goes to `openPlace`, with how a browser would open it: in a tab behind this one for
 * Ctrl+click and the middle button, in one that shows with Shift as well, and in a window for
 * Shift+click.
 */
export function keepInLoom(
  window: BrowserWindow,
  origin: () => string,
  openPlace: (address: string, how: HandlerDetails["disposition"]) => void,
): void {
  window.webContents.on("will-navigate", (event, url) => {
    if (!mayNavigate(url, origin())) event.preventDefault();
  });
  window.webContents.setWindowOpenHandler(({ url, disposition }) => {
    if (opensInLoom(url, origin())) {
      // Without the preload, and `plugins` is what shows a PDF.
      const webPreferences = { contextIsolation: true, sandbox: true, plugins: true };
      return { action: "allow", overrideBrowserWindowOptions: { webPreferences } };
    }
    if (isPlace(url, origin())) {
      openPlace(url, disposition);
      return { action: "deny" };
    }
    const address = opensExternally(url, origin());
    // It rejects where no program is there for it, and the system has said so by then.
    if (address !== null) shell.openExternal(address).catch(console.error);
    return { action: "deny" };
  });
  window.webContents.on("did-create-window", ({ webContents }) => {
    webContents.on("will-navigate", (event, url) => {
      if (!opensInLoom(url, origin())) event.preventDefault();
    });
    webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  });
}

/** Electron grants whatever any page asks for, unless it is told otherwise. */
export function keepPermissions(session: Session, origin: () => string): void {
  session.setPermissionRequestHandler((_page, permission, answer, { requestingUrl }) =>
    answer(mayHave(permission, requestingUrl, origin())),
  );
  session.setPermissionCheckHandler((_page, permission, requestingOrigin) =>
    mayHave(permission, requestingOrigin, origin()),
  );
}

/** The app's icon, from the web build's: installed beside it, else in the checkout. */
export function appIcon(): string {
  return app.isPackaged
    ? join(process.resourcesPath, "web", "icons", "icon-512.png")
    : join(import.meta.dirname, "..", "..", "..", "web", "public", "icons", "icon-512.png");
}

/** In dev, Vite may still be starting; keep trying until the page loads. */
export async function loadWithRetry(window: BrowserWindow, url: string): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await window.loadURL(url);
      return;
    } catch (error) {
      if (attempt >= 40 || window.isDestroyed()) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}
