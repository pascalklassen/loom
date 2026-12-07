// Electron main: a shell around the Loom server (docs/decisions/one-wire.md).
// It owns the window and the server's lifecycle; the window is a browser on
// the server's loopback URL, secured as loopback-security.md says.

import { createRequire } from "node:module";
import { join } from "node:path";
import { app, BrowserWindow, session, shell } from "electron";
import { mayNavigate, opensExternally } from "./navigation.ts";
import { ServerHost, type ServerInfo } from "./server-host.ts";

/** Set by `pnpm dev`: the Vite dev server that proxies to the server. */
const devOrigin = process.env.LOOM_DEV_ORIGIN;
const devServerPort = Number(process.env.LOOM_SERVER_PORT ?? 7420);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  void run();
}

async function run(): Promise<void> {
  let window: BrowserWindow | null = null;
  let appOrigin = "";

  app.on("second-instance", () => {
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });

  await app.whenReady();

  const server = new ServerHost({
    entry: createRequire(import.meta.url).resolve("@loom/server/main"),
    port: devOrigin ? devServerPort : 0,
    extraArgs: devOrigin ? ["--dev-origin", devOrigin] : [],
    onReady: async (info) => {
      appOrigin = devOrigin ?? `http://127.0.0.1:${info.port}`;
      await setSessionCookie(appOrigin, info);
    },
  });
  app.on("before-quit", () => server.stop());

  await server.run();
  window = createWindow(() => appOrigin);
  await loadWithRetry(window, appOrigin);
  window.on("closed", () => (window = null));

  app.on("window-all-closed", () => app.quit());
}

/** The launch secret as the session cookie, set before the window loads, so no URL carries it. */
async function setSessionCookie(origin: string, { port, secret }: ServerInfo): Promise<void> {
  await session.defaultSession.cookies.set({
    url: origin,
    name: `loom_session_${port}`,
    value: secret,
    httpOnly: true,
    sameSite: "strict",
    path: "/",
  });
}

function createWindow(origin: () => string): BrowserWindow {
  const window = new BrowserWindow({
    width: 1200,
    height: 800,
    title: "Loom",
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      preload: join(import.meta.dirname, "../preload/index.cjs"),
    },
  });

  // The window stays on the server's origin.
  window.webContents.on("will-navigate", (event, url) => {
    if (!mayNavigate(url, origin())) event.preventDefault();
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (opensExternally(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  return window;
}

/** In dev, Vite may still be starting; keep trying until the page loads. */
async function loadWithRetry(window: BrowserWindow, url: string): Promise<void> {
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
