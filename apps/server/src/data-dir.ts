// Where a server started without --data-dir keeps its databases: the folder
// Electron calls `userData` for an app named "Loom", so a headless server and
// the installed desktop app share one set of Projects.

import { homedir } from "node:os";
import { join } from "node:path";

export function defaultDataDir(appName = "Loom"): string {
  const home = homedir();
  switch (process.platform) {
    case "win32":
      return join(process.env.APPDATA ?? join(home, "AppData", "Roaming"), appName);
    case "darwin":
      return join(home, "Library", "Application Support", appName);
    default:
      return join(process.env.XDG_CONFIG_HOME ?? join(home, ".config"), appName);
  }
}
