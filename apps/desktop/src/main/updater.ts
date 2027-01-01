// Updates: electron-updater reads GitHub Releases and downloads a new version
// in the background. It installs only while no agent works and no workspace is
// mid-step, so an update never cuts work off: once the server says it is idle,
// the tray offers "Restart to update", and on Windows quitting installs it too.
//
// On Linux the deb's update is installed with pkexec, which asks for the
// person's password. That happens only on "Restart to update", never on
// quitting, which could be a logout with nobody to answer.
//
// The repository is private, so before each check the updater asks for the
// person's GitHub token (gh's, through the server) and reads the releases with
// it; without one it skips the check. The token stays in memory.
//
// LOOM_UPDATE_URL points the updater at a plain folder of release files
// instead (a local test of the whole update path); LOOM_DISABLE_UPDATES turns
// it off. Builds that aren't packaged never update.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { t } from "@loom/language";
import { app, Notification } from "electron";
import electronUpdater, { type UpdateInfo } from "electron-updater";
import { inTrayFlag } from "./start-at-sign-in.ts";
import { githubFeed, lookForUpdate, type GithubFeed } from "./update-feed.ts";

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
  /** The person's GitHub token, or null; asked for before each check. */
  githubToken(): Promise<string | null>;
}

export interface Updater {
  /** Installs now if nothing would be cut off; else says why, and installs
   * once idle. Also says why when installing failed, as a refused password. */
  restartToUpdate(): Promise<string | null>;
}

export function startUpdater(hooks: UpdaterHooks): Updater | null {
  if (!app.isPackaged || process.env.LOOM_DISABLE_UPDATES) return null;

  const localFeed = process.env.LOOM_UPDATE_URL;
  if (localFeed) {
    // As GitHub's provider does itself.
    autoUpdater.setFeedURL({ provider: "generic", url: localFeed, useMultipleRangeRequest: false });
  }
  const github = localFeed ? null : readGithubFeed();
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
      // Silent, and Loom starts again on the new version. On Linux that start
      // would repeat this one's arguments, and so could stay in the tray.
      autoUpdater.quitAndInstall(true, process.platform !== "linux");
    } finally {
      autoUpdater.off("error", onError);
    }
    if (!failure && process.platform === "linux") {
      app.relaunch({ args: process.argv.slice(1).filter((arg) => arg !== inTrayFlag) });
    }
    return failure ? t("desktop.update.notInstalled", { why: (failure as Error).message }) : null;
  };

  const pollIdle = async () => {
    if (!ready) return;
    const reason = await hooks.busy().catch(() => t("desktop.update.silent"));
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
        title: t("desktop.update.ready", { version: ready.version }),
        body: t("desktop.update.how"),
      }).show();
    }
  };

  autoUpdater.on("update-downloaded", (info) => {
    ready = info;
    void pollIdle();
  });
  autoUpdater.on("error", (error) => console.error("[updater]", error.message));

  const check = async () => {
    if (github) {
      const token = await hooks.githubToken().catch(() => null);
      if (!token) {
        console.log("[updater] Not checking: gh isn't signed in to GitHub (gh auth login).");
        return;
      }
      // GitHub's providers, private included, make one range request at a time.
      autoUpdater.setFeedURL({ provider: "github", ...github, private: true, token });
    }
    await lookForUpdate(app.getVersion(), async (candidatesToo) => {
      autoUpdater.allowPrerelease = candidatesToo;
      const result = await autoUpdater.checkForUpdates().catch(() => null);
      return result?.isUpdateAvailable ?? false;
    });
  };
  void check();
  setInterval(() => void check(), checkEveryMs).unref();
  setInterval(() => void pollIdle(), idlePollMs).unref();

  return {
    restartToUpdate: async () => {
      if (!ready) return t("desktop.update.none");
      const reason = await hooks.busy().catch(() => t("desktop.update.silent"));
      if (reason) {
        installWhenIdle = true;
        return t("desktop.update.later", { busy: reason });
      }
      return install();
    },
  };
}

/** The repository electron-builder wrote into the installed app's app-update.yml. */
function readGithubFeed(): GithubFeed | null {
  try {
    return githubFeed(readFileSync(join(process.resourcesPath, "app-update.yml"), "utf8"));
  } catch {
    return null;
  }
}
