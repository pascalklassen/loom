// The line of tabs, or the top bar where there are none, as the desktop window's title bar
// (host.titleBar): the window's own buttons sit over its right end, in its colours and as tall
// as it is.
// Sent again when the side, the theme or the zoom changes.

import { useShownSide, useShownTheme } from "@loom/ui/lib/document-theme";
import { useEffect, useSyncExternalStore, type RefObject } from "react";
import { host } from "../host.ts";

export function useTitleBarLook(bar: RefObject<HTMLElement | null>, isTitleBar = true): void {
  const side = useShownSide();
  const theme = useShownTheme();
  const scale = useSyncExternalStore(subscribeToScale, () => window.devicePixelRatio);
  useEffect(() => {
    const element = bar.current;
    if (!host.titleBar || !element || !isTitleBar) return;
    const style = getComputedStyle(element);
    const color = hexOf(style.backgroundColor);
    const symbolColor = hexOf(style.color);
    if (!color || !symbolColor) return;
    host.titleBar
      .setLook({ color, symbolColor, height: element.clientHeight })
      .catch((error: unknown) =>
        console.warn("[title bar] Couldn't paint the window's buttons", error),
      );
  }, [bar, isTitleBar, side, theme, scale]);
}

/**
 * Calls `listener` when the page's scale changes: a zoom, or a move to a
 * screen of another density.
 */
function subscribeToScale(listener: () => void): () => void {
  let media: MediaQueryList;
  const changed = () => {
    listener();
    watch();
  };
  const watch = () => {
    media = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    media.addEventListener("change", changed, { once: true });
  };
  watch();
  return () => media.removeEventListener("change", changed);
}

/** A computed colour (tokens are oklch) as `#rrggbb`, through a canvas, which converts to sRGB. */
export function hexOf(colour: string): string | null {
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.fillStyle = colour;
  context.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
  return `#${[red, green, blue].map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}
