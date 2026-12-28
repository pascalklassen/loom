// "Start Loom when I sign in". The system holds the switch, not Loom's
// settings: it belongs to this computer, and the person can turn it off in the
// system's own settings too. Windows keeps it in the registry, through
// Electron; Linux in a file in the autostart folder.

import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { writeFileAtomic } from "./atomic-file.ts";
import { autostartEntry, entryIsOn } from "./autostart-entry.ts";

/** Starts Loom in the tray, without a window. */
export const inTrayFlag = "--in-tray";

/** The entry's name in the registry, which the uninstaller removes (installer/loom.nsh). */
const registryName = "Loom";

export interface StartAtSignIn {
  read(): boolean;
  set(on: boolean): void;
}

/** Null where Loom can't offer it: on macOS, and under `pnpm dev`, whose page needs Vite. */
export function startAtSignIn(dev: boolean): StartAtSignIn | null {
  if (dev) return null;
  // A source checkout runs Electron itself, which needs to be told the app.
  const args = [...(app.isPackaged ? [] : [app.getAppPath()]), inTrayFlag];
  if (process.platform === "win32") {
    return {
      read: () =>
        app
          .getLoginItemSettings()
          .launchItems.some((item) => item.name === registryName && item.enabled),
      set: (on) => app.setLoginItemSettings({ openAtLogin: on, name: registryName, args }),
    };
  }
  if (process.platform === "linux") {
    // appData is the person's config folder: $XDG_CONFIG_HOME or ~/.config.
    const path = join(app.getPath("appData"), "autostart", "loom.desktop");
    return {
      read: () => {
        try {
          return entryIsOn(readFileSync(path, "utf8"));
        } catch {
          return false;
        }
      },
      set: (on) => {
        if (on) writeFileAtomic(path, autostartEntry([process.execPath, ...args]));
        else rmSync(path, { force: true });
      },
    };
  }
  return null;
}
