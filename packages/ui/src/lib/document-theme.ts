// The look `<html>` has: its Appearance, as the class `light` or `dark`, and
// its Theme, laid over tokens.css as a stylesheet of its own. What draws from
// code (Monaco, Shiki, the desktop window's buttons) follows both here.

import type { Appearance } from "@loom/contract";
import { useSyncExternalStore } from "react";
import { loomTheme, themeCss, type Side, type Theme } from "./theme.ts";

const darkQuery = "(prefers-color-scheme: dark)";

/** The theme's stylesheet; apps/web/public/first-paint.js puts it there before the first paint. */
const styleId = "loom-theme";

/**
 * Puts `dark` or `light` on `<html>`, and keeps following the system while the
 * Appearance is `system`. Returns a function that stops following.
 */
export function applyAppearance(appearance: Appearance): () => void {
  const media = window.matchMedia(darkQuery);
  const apply = () => {
    const dark = appearance === "dark" || (appearance === "system" && media.matches);
    setSide(dark ? "dark" : "light");
  };
  apply();
  if (appearance !== "system") return () => {};
  media.addEventListener("change", apply);
  return () => media.removeEventListener("change", apply);
}

function setSide(side: Side) {
  const root = document.documentElement;
  if (root.classList.contains(side)) return;
  atOnce(() => {
    root.classList.remove("dark", "light");
    root.classList.add(side);
  });
}

/** Paper is white, so what is printed has the light side, for as long as that takes. */
export function printInLight(): void {
  let before = shownSide();
  window.addEventListener("beforeprint", () => {
    before = shownSide();
    setSide("light");
  });
  window.addEventListener("afterprint", () => setSide(before));
}

let shown = loomTheme;
const listeners = new Set<() => void>();

/** Draws everything in `theme` from now on, on both its sides. */
export function applyTheme(theme: Theme): void {
  const css = themeCss(theme);
  let style = document.getElementById(styleId);
  if (theme === shown && (style?.textContent ?? "") === css) return;
  atOnce(() => {
    if (!style) {
      style = document.createElement("style");
      style.id = styleId;
      document.head.append(style);
    }
    style.textContent = css;
    shown = theme;
    for (const listener of listeners) listener();
  });
}

/** Changes the look without the transitions of what it colours, which would run unevenly. */
function atOnce(change: () => void) {
  const root = document.documentElement;
  root.classList.add("theme-transition-disabled");
  change();
  // A phone's browser draws its own bars in the page's colour.
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    meta.setAttribute("content", shown[shownSide()].tokens["background"]!);
  }
  // Two frames: the first paints the new palette, the second re-enables transitions.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => root.classList.remove("theme-transition-disabled")),
  );
}

export function shownSide(): Side {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

export function shownTheme(): Theme {
  return shown;
}

/** Calls `listener` when another theme shows, until the function it returns is called. */
export function onThemeChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The side of the theme that shows, kept current while mounted. */
export function useShownSide(): Side {
  return useSyncExternalStore(onSideChange, shownSide);
}

/** The theme that shows, kept current while mounted. */
export function useShownTheme(): Theme {
  return useSyncExternalStore(onThemeChange, shownTheme);
}

function onSideChange(listener: () => void): () => void {
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}
