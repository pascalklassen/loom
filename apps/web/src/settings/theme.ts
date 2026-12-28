// Applies the theme setting to <html>, now and whenever any client changes
// it. This browser remembers the last theme it applied, and
// public/first-paint.js puts it on <html> before the first paint; the setting
// on the server decides.

import { applyDocumentTheme, type ThemePreference } from "@loom/ui/lib/document-theme";
import { QueryObserver, type QueryClient } from "@tanstack/react-query";
import { themePreference } from "@loom/contract";
import { settingsQuery } from "./settings-query.ts";

/** public/first-paint.js reads it too. */
const hintKey = "loom.theme";

/** main.tsx calls this once, before the first render. */
export function followThemeSetting(queryClient: QueryClient): void {
  let preference: ThemePreference = readHint() ?? "system";
  let stopFollowing = applyDocumentTheme(preference);
  // Holds the settings query for the page's life, so it stays live.
  new QueryObserver(queryClient, settingsQuery).subscribe(({ data }) => {
    if (!data || data.theme === preference) return;
    preference = data.theme;
    stopFollowing();
    stopFollowing = applyDocumentTheme(preference);
    writeHint(preference);
  });
}

function readHint(): ThemePreference | null {
  try {
    const parsed = themePreference.safeParse(localStorage.getItem(hintKey));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function writeHint(preference: ThemePreference): void {
  try {
    localStorage.setItem(hintKey, preference);
  } catch {
    // Storage is off; the next load starts from the system theme.
  }
}
