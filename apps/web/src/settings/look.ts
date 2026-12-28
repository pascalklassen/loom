// Applies the Theme and the Appearance to <html>, now and whenever any client
// changes them. This browser remembers the last look it had, and
// public/first-paint.js puts it on <html> before the first paint; the settings
// on the server decide.

import { applyAppearance, applyTheme } from "@loom/ui/lib/document-theme";
import { loomTheme, shippedThemes, themeCss, type Theme } from "@loom/ui/lib/theme";
import { QueryObserver, type QueryClient } from "@tanstack/react-query";
import { appearance, defaultSettings, type Settings } from "@loom/contract";
import { settingsQuery } from "./settings-query.ts";

/** public/first-paint.js reads it too: the Theme's own CSS is in it. */
const hintKey = "loom.look";

type Look = Pick<Settings, "theme" | "appearance">;

/** The Theme of this id. One that isn't there (any more) is Loom's own. */
export const themeOf = (id: string): Theme =>
  Object.hasOwn(shippedThemes, id) ? shippedThemes[id]! : loomTheme;

/** main.tsx calls this once, before the first render. */
export function followLook(queryClient: QueryClient): void {
  let look = readHint();
  let stopFollowing = applyAppearance(look.appearance);
  applyTheme(themeOf(look.theme));
  let settled = false;
  // Holds the settings query for the page's life, so it stays live.
  new QueryObserver(queryClient, settingsQuery).subscribe(({ data }) => {
    if (!data) return;
    const { theme, appearance: chosen } = data;
    if (settled && theme === look.theme && chosen === look.appearance) return;
    settled = true;
    look = { theme, appearance: chosen };
    stopFollowing();
    stopFollowing = applyAppearance(chosen);
    applyTheme(themeOf(theme));
    writeHint(look);
  });
}

function readHint(): Look {
  try {
    const kept = JSON.parse(localStorage.getItem(hintKey) ?? "{}") as Partial<Look>;
    return {
      theme: String(kept.theme),
      appearance: appearance.catch(defaultSettings.appearance).parse(kept.appearance),
    };
  } catch {
    return defaultSettings;
  }
}

function writeHint(look: Look): void {
  try {
    localStorage.setItem(hintKey, JSON.stringify({ ...look, css: themeCss(themeOf(look.theme)) }));
  } catch {
    // Storage is off; the next load starts from Loom's own theme and the system's side.
  }
}
