// What differs between systems about the Quick note window: where it opens, what kind
// of window it is and how the focus goes back. Nobody could try it on Windows or macOS
// when it was written; each rule names what it rests on.

import type { BrowserWindow, BrowserWindowConstructorOptions, Rectangle } from "electron";

/** Room for the longest month over the box's own bar, with the lines under its calendar. */
const size = { width: 520, height: 440 };

/** Where it opens in a screen's work area, with Loom's text at this zoom. */
export function boundsOn(screen: Rectangle, zoomFactor: number): Rectangle {
  const width = Math.min(Math.round(size.width * zoomFactor), screen.width);
  const height = Math.min(Math.round(size.height * zoomFactor), screen.height);
  return {
    x: screen.x + Math.round((screen.width - width) / 2),
    y: screen.y + Math.min(Math.round(screen.height / 5), screen.height - height),
    width,
    height,
  };
}

/**
 * Moves it there. Between screens of different scales Windows can give a window another
 * size on the way (electron#10862, still open), and then the same again is right: it is
 * on its screen by then.
 */
export function moveTo(
  window: { getBounds(): Rectangle; setBounds(bounds: Rectangle): void },
  bounds: Rectangle,
): void {
  window.setBounds(bounds);
  const { width, height } = window.getBounds();
  if (width !== bounds.width || height !== bounds.height) window.setBounds(bounds);
}

/**
 * The kind of window. On macOS a panel: it takes the keyboard without making Loom the
 * active app (NativeWindowMac::Show), so closing it leaves the other program in front,
 * and Loom's own window where it was. On Windows no button of its own in the taskbar,
 * since its shortcut brings it back; Linux doesn't know that option.
 */
export function windowKind(platform: NodeJS.Platform): BrowserWindowConstructorOptions {
  if (platform === "darwin") return { type: "panel" };
  return platform === "win32" ? { skipTaskbar: true } : {};
}

/**
 * Closes it, and the program from before has the focus again. On Windows, Electron hides
 * a window without making another one active (HWNDMessageHandler::Hide), so the keyboard
 * would go nowhere; `blur` before that makes the next visible window below it the active
 * one (HWNDMessageHandler::Deactivate), which is the one from before. Elsewhere the
 * system or its window manager sees to it, and Wayland has no `blur`.
 */
export function leave(
  window: Pick<BrowserWindow, "isVisible" | "isFocused" | "blur" | "hide">,
  platform: NodeJS.Platform,
): void {
  if (!window.isVisible()) return;
  if (platform === "win32" && window.isFocused()) window.blur();
  window.hide();
}
