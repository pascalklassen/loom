// The window's title bar. On Windows the page's line of tabs is the title bar: it
// moves the window, Windows draws its own minimize, maximize and close over
// the bar's right end (so Snap layouts still open from maximize), and the
// application menu opens from a button at the bar's start instead of a menu bar.
// macOS and Linux keep their native title bar for now.

import type { BrowserWindowConstructorOptions, TitleBarOverlayOptions } from "electron";

/** Whether the page draws the title bar: the preload offers its capability only then. */
export const pageDrawsTitleBar = process.platform === "win32";

/**
 * The line's height in CSS pixels, without the hairline under it. The page reports it again,
 * with its colours, once it has painted.
 */
const lineHeight = 39;

/** A page's colours until it has painted: tokens.css's, in hex. */
export const chromeColours = {
  light: { color: "#ffffff", symbolColor: "#383734" },
  dark: { color: "#191919", symbolColor: "#d9d8d5" },
};
/** The line's, which has the sidebar's tone. */
export const lineColours = {
  light: { ...chromeColours.light, color: "#f9f8f7" },
  dark: { ...chromeColours.dark, color: "#202020" },
};

export function titleBarOptions(dark: boolean): BrowserWindowConstructorOptions {
  if (!pageDrawsTitleBar) return {};
  return {
    titleBarStyle: "hidden",
    titleBarOverlay: { ...lineColours[dark ? "dark" : "light"], height: lineHeight },
  };
}

/** Whether a page's colour is one, as `#rrggbb`. */
export const isHexColour = (colour: unknown): colour is string =>
  typeof colour === "string" && /^#[0-9a-f]{6}$/i.test(colour);

/**
 * The overlay the page asks for, checked: colours as `#rrggbb`, the height in
 * CSS pixels, scaled here by the page's zoom. Null when it doesn't hold.
 */
export function overlayFromPage(
  request: unknown,
  zoomFactor: number,
): TitleBarOverlayOptions | null {
  if (typeof request !== "object" || request === null) return null;
  const { color, symbolColor, height } = request as Record<string, unknown>;
  if (!isHexColour(color) || !isHexColour(symbolColor)) return null;
  if (typeof height !== "number" || !Number.isFinite(height) || height < 16 || height > 120) {
    return null;
  }
  return { color, symbolColor, height: Math.round(height * zoomFactor) };
}

/** Where the menu opens, in the window's pixels: CSS pixels scaled by the page's zoom. */
export function menuPointFromPage(
  request: unknown,
  zoomFactor: number,
): { x: number; y: number } | null {
  if (typeof request !== "object" || request === null) return null;
  const { x, y } = request as Record<string, unknown>;
  if (typeof x !== "number" || typeof y !== "number") return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0) return null;
  return { x: Math.round(x * zoomFactor), y: Math.round(y * zoomFactor) };
}
