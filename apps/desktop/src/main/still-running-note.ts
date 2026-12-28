// Says once, the first time the window is closed, that Loom goes on in the
// tray. That it was said is kept in the profile, in a file of the shell's own:
// it is about this computer, so it isn't one of the settings on the server.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { app, dialog } from "electron";
import { writeFileAtomic } from "./atomic-file.ts";

const where =
  process.platform === "win32"
    ? "Its icon is next to the clock, maybe behind the arrow there."
    : "Its icon is in the tray.";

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
    message: "Loom is still running",
    buttons: ["OK"],
    detail: `${where} Agents go on, and your phone still reaches Loom. To end it, choose Quit in the tray's menu or in the File menu.`,
  });
}
