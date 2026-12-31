// The Quick note box as a small window of its own, over whatever program is in front.
// It is made once and then only hidden, so that it is there at the press of the
// shortcut: what the person types next must not go to the other program, and Windows
// lets Loom take the focus only until they press another key there. The page
// (apps/web/src/quick-note/quick-note-window.tsx) says when it has painted, and when it closes.

import { t } from "@loom/language";
import { BrowserWindow, nativeTheme, screen } from "electron";
import { appIcon, keepInLoom, loadWithRetry, pagePreferences } from "./loom-page.ts";
import { boundsOn, leave, moveTo, windowKind } from "./quick-note-placing.ts";
import { offerTextMenu } from "./right-click.ts";
import { chromeColours } from "./title-bar.ts";

export interface QuickNoteWindow {
  /** Makes it ready, without showing it. */
  prepare(): void;
  /** Shows it on the screen the person is on, with the focus. */
  open(): void;
  /** Its page has painted, on this background. */
  painted(sender: BrowserWindow, background: string): void;
  /** Closes it, and the program from before has the focus again. */
  close(sender: BrowserWindow): void;
}

export function quickNoteWindow({
  origin,
  offScreen,
  quitting,
  openPlace,
}: {
  origin: () => string;
  /** The end-to-end tests keep it off the screen. */
  offScreen: boolean;
  quitting: () => boolean;
  /** Opens a place in Loom in a window of its own. */
  openPlace: (address: string) => void;
}): QuickNoteWindow {
  let window: BrowserWindow | null = null;
  let hasPainted = false;
  /** The person asked for it before it was ready. */
  let wanted = false;

  const make = () => {
    const made = new BrowserWindow({
      ...windowKind(process.platform),
      title: t("quickNote.title"),
      show: false,
      frame: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      backgroundColor: chromeColours[nativeTheme.shouldUseDarkColors ? "dark" : "light"].color,
      ...(process.platform === "linux" ? { icon: appIcon() } : {}),
      // Hidden, it goes on painting: it shows what it holds now, not what it held before.
      webPreferences: { ...pagePreferences(), backgroundThrottling: false },
    });
    window = made;
    hasPainted = false;
    keepInLoom(made, origin, openPlace);
    offerTextMenu(made);
    made.on("close", (event) => {
      if (quitting()) return;
      event.preventDefault();
      leave(made, process.platform);
    });
    made.on("closed", () => {
      if (window === made) window = null;
    });
    // The next press makes another.
    const fails = (why: unknown) => {
      if (made.isDestroyed()) return;
      console.error("[desktop] The Quick note window failed:", why);
      made.destroy();
    };
    made.webContents.on("render-process-gone", (_event, { reason }) => fails(reason));
    loadWithRetry(made, `${origin()}/quick-note.html`).catch(fails);
  };

  const show = (shown: BrowserWindow) => {
    wanted = false;
    if (offScreen) {
      shown.setPosition(-20_000, -20_000);
      return shown.showInactive();
    }
    if (!shown.isVisible()) {
      // The pointer is the nearest thing to where the person is. Wayland tells nobody
      // where that is and places windows itself.
      const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      moveTo(shown, boundsOn(workArea, shown.webContents.getZoomFactor()));
    }
    shown.show();
    shown.focus();
  };

  return {
    prepare: () => {
      if (!window) make();
    },
    open: () => {
      if (!window) make();
      if (hasPainted) show(window!);
      else wanted = true;
    },
    painted: (sender, background) => {
      if (sender !== window) return;
      // What the system shows of it before the page's first frame.
      sender.setBackgroundColor(background);
      hasPainted = true;
      if (wanted) show(sender);
    },
    close: (sender) => {
      if (sender === window) leave(sender, process.platform);
    },
  };
}
