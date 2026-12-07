import { useSyncExternalStore } from "react";

/** The user's choice. `system` follows `prefers-color-scheme`. */
export type ThemePreference = "system" | "light" | "dark";

const darkQuery = "(prefers-color-scheme: dark)";

/**
 * Puts `dark` or `light` on `<html>` for the preference, and keeps following
 * the system while the preference is `system`. Returns a function that stops
 * following.
 */
export function applyDocumentTheme(preference: ThemePreference): () => void {
  const media = window.matchMedia(darkQuery);
  const apply = () => {
    const dark = preference === "dark" || (preference === "system" && media.matches);
    setThemeClass(dark ? "dark" : "light");
  };
  apply();
  if (preference !== "system") return () => {};
  media.addEventListener("change", apply);
  return () => media.removeEventListener("change", apply);
}

function setThemeClass(theme: "dark" | "light") {
  const root = document.documentElement;
  if (root.classList.contains(theme)) return;
  // Transitions on token-driven properties would animate the swap unevenly.
  root.classList.add("theme-transition-disabled");
  root.classList.remove("dark", "light");
  root.classList.add(theme);
  // Two frames: the first paints the new palette, the second re-enables transitions.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => root.classList.remove("theme-transition-disabled")),
  );
}

/** The theme on `<html>` now, kept current while mounted. */
export function useDocumentTheme(): "dark" | "light" {
  return useSyncExternalStore(subscribeToThemeClass, readThemeClass);
}

function readThemeClass(): "dark" | "light" {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

function subscribeToThemeClass(listener: () => void): () => void {
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}
