// Says once, the first time the window is closed, that Loom goes on in the
// tray. That it was said is kept in the profile, in a file of the shell's own:
// it is about this computer, so it isn't one of the settings on the server.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { t } from "@loom/language";
import { app, dialog } from "electron";
import { writeFileAtomic } from "./atomic-file.ts";

export function sayStillRunningOnce(): void {
  const said = join(app.getPath("userData"), "said-still-running");
  if (existsSync(said)) return;
  try {
    writeFileAtomic(said, "");
  } catch (error) {
    // Better said twice than not at all.
    console.error("[desktop] Couldn't keep that the note was shown:", error);
  }
  // A message box, not a notification: those can be off, or missed.
  void dialog.showMessageBox({
    type: "info",
    message: t("desktop.stillRunning.title"),
    buttons: [t("desktop.stillRunning.ok")],
    detail:
      process.platform === "win32"
        ? t("desktop.stillRunning.byTheClock")
        : t("desktop.stillRunning.inTheTray"),
  });
}
