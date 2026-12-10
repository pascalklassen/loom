// Updates (plan step 5.8, docs/decisions/stack-and-tooling.md, "Packaging"):
// electron-updater reads GitHub Releases and downloads a new version in the
// background. It installs only while no agent works and no task is mid-step,
// so an update never cuts work off: once the server says it is idle, the tray
// offers "Restart to update", and on Windows quitting installs it too.
//
// On Linux (plan step 7.6) the deb's update is installed with pkexec, which
// asks for the person's password. That happens only on "Restart to update",
// never on quitting, which could be a logout with nobody to answer.
//
// LOOM_UPDATE_URL points the updater at a plain folder of release files
// instead (a local test of the whole update path); LOOM_DISABLE_UPDATES turns
// it off. Builds that aren't packaged never update.

import { app, Notification } from "electron";
import electronUpdater, { type UpdateInfo } from "electron-updater";

// electron-updater is CommonJS; its named exports aren't visible to ESM.
const { autoUpdater } = electronUpdater;

/** How often a pending update asks whether the server is idle. */
const idlePollMs = 15_000;
/** How often Loom looks for a new version. */
const checkEveryMs = 4 * 60 * 60_000;

export interface UpdaterHooks {
  /** Why restarting now would cut work off, or null. */
  busy(): Promise<string | null>;
  /** Called when "Restart to update" should show, with the new version, or null to hide it. */
  onReady(version: string | null): void;
}

export interface Updater {
  /** Installs now if nothing would be cut off; else says why, and installs
   * once idle. Also says why when installing failed, as a refused password. */
  restartToUpdate(): Promise<string | null>;
}

export function startUpdater(hooks: UpdaterHooks): Updater | null {
  if (!app.isPackaged || process.env.LOOM_DISABLE_UPDATES) return null;

  if (process.env.LOOM_UPDATE_URL) {
    // As GitHub's provider does itself (docs/decisions/stack-and-tooling.md).
    autoUpdater.setFeedURL({
      provider: "generic",
      url: process.env.LOOM_UPDATE_URL,
      useMultipleRangeRequest: false,
    });
  }
  autoUpdater.autoDownload = true;
  // Releases ship the full installer, never a web installer.
  autoUpdater.disableWebInstaller = true;
  // Quitting is the person's own choice, so an update may go in then; but
  // not on Linux, where it would ask for a password at logout.
  autoUpdater.autoInstallOnAppQuit = process.platform !== "linux";
  autoUpdater.logger = {
    info: (message: unknown) => console.log("[updater]", message),
    warn: (message: unknown) => console.warn("[updater]", message),
    error: (message: unknown) => console.error("[updater]", message),
    debug: () => {},
  };

  let ready: UpdateInfo | null = null;
  let installWhenIdle = false;
  let notified = false;

  /** Installs, and Loom starts again on the new version; else says why not. */
  const install = (): string | null => {
    // The installer runs before quitAndInstall returns, and a failure (a
    // refused password on Linux) is reported as an error, with Loom left running.
    let failure: Error | null = null;
    const onError = (error: Error) => (failure = error);
    autoUpdater.once("error", onError);
    try {
      // Silent, and Loom starts again on the new version.
      autoUpdater.quitAndInstall(true, true);
    } finally {
      autoUpdater.off("error", onError);
    }
    return failure ? `The update wasn't installed: ${(failure as Error).message}` : null;
  };

  const pollIdle = async () => {
    if (!ready) return;
    const reason = await hooks.busy().catch(() => "The server didn't answer.");
    if (reason) {
      hooks.onReady(null);
      return;
    }
    hooks.onReady(ready.version);
    if (installWhenIdle) {
      installWhenIdle = false;
      const why = install();
      if (why) console.error("[updater]", why);
      return;
    }
    if (!notified && Notification.isSupported()) {
      notified = true;
      new Notification({
        title: `Loom ${ready.version} is ready`,
        body: "Choose Restart to Update in Loom's tray menu or File menu.",
      }).show();
    }
  };

  autoUpdater.on("update-downloaded", (info) => {
    ready = info;
    void pollIdle();
  });
  autoUpdater.on("error", (error) => console.error("[updater]", error.message));

  const check = () => void autoUpdater.checkForUpdates().catch(() => {});
  check();
  setInterval(check, checkEveryMs).unref();
  setInterval(() => void pollIdle(), idlePollMs).unref();

  return {
    restartToUpdate: async () => {
      if (!ready) return "No update is ready.";
      const reason = await hooks.busy().catch(() => "The server didn't answer.");
      if (reason) {
        installWhenIdle = true;
        return `${reason} Loom restarts to update once that is done.`;
      }
      return install();
    },
  };
}
