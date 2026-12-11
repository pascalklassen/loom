// Electron main: a shell around the Loom server (docs/decisions/one-wire.md).
// It owns the window and the server's lifecycle; the window is a browser on
// the server's loopback URL, secured as loopback-security.md says.

import { createRequire } from "node:module";
import { join } from "node:path";
import { app, BrowserWindow, dialog, session, shell } from "electron";
import { installHostCapabilities } from "./host-capabilities.ts";
import { mayNavigate, opensExternally } from "./navigation.ts";
import { ServerHost, ServerRefusedError, type ServerInfo } from "./server-host.ts";
import { installShellUi } from "./shell-ui.ts";
import { startUpdater, type Updater } from "./updater.ts";

/** Set by `pnpm dev`: the Vite dev server that proxies to the server. */
const devOrigin = process.env.LOOM_DEV_ORIGIN || undefined;
const devServerPort = Number(process.env.LOOM_SERVER_PORT ?? 7420);

// The profile: Electron's own data and the server's databases. A dev build
// keeps its own, so it never touches the installed app's Projects, and tests
// name a fresh one. A separate profile also means a separate single-instance
// lock, so each can run beside the others.
app.setPath(
  "userData",
  process.env.LOOM_USER_DATA_DIR || join(app.getPath("appData"), devOrigin ? "Loom Dev" : "Loom"),
);

/**
 * The end-to-end tests keep the window off the screen and out of the workspacebar
 * (e2e/fixtures.ts), so a run doesn't take over the person's screen. Windows
 * would call such a window occluded and stop painting it; these switches keep
 * it rendering at full speed.
 */
const offScreen = process.env.LOOM_E2E_HIDDEN === "1";
if (offScreen) {
  app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
  app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
  app.commandLine.appendSwitch("disable-renderer-backgrounding");
}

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
    entry: serverEntry(),
    port: devOrigin ? devServerPort : 0,
    extraArgs: [
      "--data-dir",
      app.getPath("userData"),
      ...(app.isPackaged ? ["--web-root", join(process.resourcesPath, "web")] : []),
      ...(devOrigin ? ["--dev-origin", devOrigin] : []),
    ],
    onReady: async (info) => {
      appOrigin = devOrigin ?? `http://127.0.0.1:${info.port}`;
      await setSessionCookie(appOrigin, info);
    },
  });
  app.on("before-quit", () => server.stop());

  try {
    await server.run();
  } catch (error) {
    if (!(error instanceof ServerRefusedError)) throw error;
    // Another server, such as `loom serve`, holds this profile's data folder.
    dialog.showErrorBox("Loom can't start", error.message);
    app.quit();
    return;
  }
  installHostCapabilities(() => appOrigin);
  window = createWindow(() => appOrigin);
  window.on("closed", () => (window = null));

  let updater: Updater | null = null;
  // Kept referenced: a collected Tray disappears.
  const shellUi = installShellUi({
    showWindow: () => {
      if (!window) return;
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
    },
    openInBrowser: () => void openInBrowser(server, appOrigin),
    restartToUpdate: () =>
      void updater?.restartToUpdate().then((why) => {
        if (why) {
          void dialog.showMessageBox({
            type: "info",
            message: "Loom didn't restart to update",
            detail: why,
          });
        }
      }),
  });
  app.on("before-quit", () => shellUi.tray.destroy());
  updater = startUpdater({
    busy: () => server.busy(),
    githubToken: () => server.githubToken(),
    onReady: (version) => shellUi.setUpdateReady(version),
  });

  await loadWithRetry(window, appOrigin);

  app.on("window-all-closed", () => app.quit());
}

/**
 * The server's built entry. Installed, it sits outside the asar archive in
 * resources/server, beside loom-job.exe, which Windows can't run from inside
 * an archive; in a source checkout it is the @loom/server package's build.
 */
function serverEntry(): string {
  return app.isPackaged
    ? join(process.resourcesPath, "server", "main.mjs")
    : createRequire(import.meta.url).resolve("@loom/server/main");
}

/**
 * Signs the default browser in with a one-time code. The code sits in the URL
 * fragment, so it reaches neither server logs nor the browser's request
 * history (loopback-security.md, "Opening a browser on the same machine").
 */
async function openInBrowser(server: ServerHost, origin: string): Promise<void> {
  try {
    const code = await server.loginCode();
    await shell.openExternal(`${origin}/login#${code}`);
  } catch (error) {
    console.error("[desktop] Open in browser failed:", error);
  }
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
    // Windows takes the window's icon from the executable; Linux needs it named.
    ...(process.platform === "linux" ? { icon: appIcon() } : {}),
    ...(offScreen ? { x: -20_000, y: -20_000, show: false, skipTaskbar: true } : {}),
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      ...(offScreen ? { backgroundThrottling: false } : {}),
    },
  });
  // Shown, so it paints at full speed, but without taking the focus.
  if (offScreen) window.showInactive();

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

/** The app's icon, from the web build's: installed beside it, else in the checkout. */
function appIcon(): string {
  return app.isPackaged
    ? join(process.resourcesPath, "web", "icons", "icon-512.png")
    : join(import.meta.dirname, "..", "..", "..", "web", "public", "icons", "icon-512.png");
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
