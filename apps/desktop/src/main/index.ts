// Electron main: a shell around the Loom server. It owns the window and the
// server's lifecycle; the window is a browser on the server's loopback URL.
// Closing the window hides it, and Loom goes on in the tray; quitting ends it.

import { createRequire } from "node:module";
import { join } from "node:path";
import { speak, spoken, t } from "@loom/language";
import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  nativeTheme,
  powerMonitor,
  session,
  shell,
} from "electron";
import { pictureBlock } from "./block-pictures.ts";
import { installHostCapabilities } from "./host-capabilities.ts";
import { appIcon, keepInLoom, loadWithRetry, pagePreferences } from "./loom-page.ts";
import { keepQuickNoteShortcut, withWindowReady } from "./quick-note-shortcut.ts";
import { quickNoteWindow } from "./quick-note-window.ts";
import { nameForNotifications, showReminder } from "./reminders.ts";
import { checkSpelling, offerTextMenu } from "./right-click.ts";
import { ServerHost, ServerRefusedError, type ServerInfo } from "./server-host.ts";
import { onSessionEnd } from "./session-end.ts";
import { installShellUi, type ShellUi } from "./shell-ui.ts";
import { inTrayFlag, startAtSignIn } from "./start-at-sign-in.ts";
import { sayStillRunningOnce } from "./still-running-note.ts";
import { systemHasTray, waitForTray } from "./system-tray.ts";
import { titleBarOptions } from "./title-bar.ts";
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
/** Shown or not, the end-to-end tests count windows: the Quick note one is made when it is asked for. */
const inTests = process.env.LOOM_E2E_HIDDEN !== undefined;
if (offScreen) {
  app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
  app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
  app.commandLine.appendSwitch("disable-renderer-backgrounding");
}

nameForNotifications();

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  void run();
}

async function run(): Promise<void> {
  let window: BrowserWindow | null = null;
  let appOrigin = "";
  /** Loom is on its way out, so closing the window really closes it. */
  let quitting = false;
  /** Started at sign-in: no window until the person asks for one. */
  let inTray = process.argv.includes(inTrayFlag);
  /** Opens the window or brings it to the front, at a place of Loom's; set once the server runs. */
  let showWindow: ((path?: string) => void) | null = null;
  /** Kept referenced: a collected Tray disappears. */
  let shellUi: ShellUi | null = null;

  app.on("before-quit", () => (quitting = true));
  app.on("second-instance", (_event, argv) => {
    if (argv.includes(inTrayFlag)) return;
    inTray = false;
    showWindow?.();
  });

  await app.whenReady();
  checkSpelling(session.defaultSession);

  const server = new ServerHost({
    entry: serverEntry(),
    port: devOrigin ? devServerPort : 0,
    extraArgs: [
      "--data-dir",
      app.getPath("userData"),
      ...(app.isPackaged ? ["--web-root", join(process.resourcesPath, "web")] : []),
      ...(devOrigin ? ["--dev-origin", devOrigin] : []),
    ],
    onLanguage: (language) => {
      if (language === spoken()) return;
      speak(language);
      shellUi?.say();
    },
    onRemind: (reminder) => {
      if (window?.isFocused()) return;
      showReminder(reminder, ({ id, path }) => {
        inTray = false;
        server.reminderSeen(id);
        showWindow?.(path);
      });
    },
    drawBlock: (pageId) => pictureBlock(pageId, () => appOrigin),
    onReady: async (info) => {
      appOrigin = devOrigin ?? `http://127.0.0.1:${info.port}`;
      await setSessionCookie(appOrigin, info);
    },
  });
  app.on("before-quit", () => server.stop());
  // Not app.quit(), which would start installing an update.
  onSessionEnd(() => {
    quitting = true;
    server.stop();
  });

  try {
    await server.run();
  } catch (error) {
    if (!(error instanceof ServerRefusedError)) throw error;
    // Another server, such as `loom serve`, holds this profile's data folder.
    dialog.showErrorBox(t("desktop.cantStart"), error.message);
    app.quit();
    return;
  }

  const quickNote = quickNoteWindow({
    origin: () => appOrigin,
    offScreen,
    quitting: () => quitting,
  });
  const kept = keepQuickNoteShortcut(globalShortcut, {
    file: join(app.getPath("userData"), "quick-note-shortcut"),
    onPress: () => quickNote.open(),
    platform: process.platform,
    env: process.env,
  });
  // One that was taken may be free by the time Settings asks for it.
  const quickNoteShortcut = withWindowReady(kept, () => {
    if (!inTests && !quitting) quickNote.prepare();
  });
  installHostCapabilities(() => appOrigin, {
    startAtSignIn: startAtSignIn(devOrigin !== undefined),
    quickNote,
    quickNoteShortcut,
  });
  /** Once Loom's own window has loaded, or stays away: it goes first. */
  const prepareQuickNote = () => void quickNoteShortcut.read();

  const openWindow = (path = "/") => {
    const opened = createWindow(() => appOrigin);
    window = opened;
    opened.on("closed", () => (window = null));
    opened.on("close", (event) => {
      if (quitting) return;
      event.preventDefault();
      void closeToTray(opened);
    });
    loadWithRetry(opened, new URL(path, appOrigin).href).then(
      prepareQuickNote,
      (error: unknown) => {
        if (!opened.isDestroyed()) throw error;
      },
    );
  };
  showWindow = (path) => {
    if (!window) return openWindow(path);
    if (path !== undefined) window.webContents.send("loom:open", path);
    if (window.isMinimized()) window.restore();
    if (offScreen) return window.showInactive();
    window.show();
    window.focus();
  };
  // Linux ends a session with SIGTERM, which Electron takes as a quit; this is
  // the computer shutting down, which it tells sooner.
  powerMonitor.on("shutdown", () => app.quit());

  // Without a tray there would be no way back to Loom but starting it again.
  if (inTray && !(await waitForTray(() => inTray))) inTray = false;

  let updater: Updater | null = null;
  shellUi = installShellUi({
    showWindow: () => showWindow?.(),
    openInBrowser: () => void openInBrowser(server, appOrigin),
    restartToUpdate: () =>
      void updater?.restartToUpdate().then((why) => {
        if (why) {
          void dialog.showMessageBox({
            type: "info",
            message: t("desktop.update.notRestarted"),
            detail: why,
          });
        }
      }),
  });
  app.on("before-quit", () => shellUi?.tray.destroy());
  updater = startUpdater({
    busy: () => server.busy(),
    githubToken: () => server.githubToken(),
    onReady: (version) => shellUi?.setUpdateReady(version),
  });

  app.on("window-all-closed", () => app.quit());
  if (inTray) prepareQuickNote();
  else if (!window) openWindow();
}

/** Hides the window and leaves Loom in the tray; quits where the system has none. */
async function closeToTray(window: BrowserWindow): Promise<void> {
  if (!(await systemHasTray())) return app.quit();
  if (window.isDestroyed()) return;
  window.hide();
  sayStillRunningOnce();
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
 * history.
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

  keepInLoom(window, origin);
  offerTextMenu(window);
  return window;
}
