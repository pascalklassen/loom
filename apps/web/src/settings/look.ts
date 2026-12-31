// Applies the Theme and the Appearance to <html>, now and whenever any client
// changes them, or the person saves a theme of their own. This browser
// remembers the last look it had, and public/first-paint.js puts it on <html>
// before the first paint; the settings on the server decide.

import { applyAppearance, applyTheme, printInLight } from "@loom/ui/lib/document-theme";
import { loomTheme, resolveTheme, shippedThemes, themeCss, type Theme } from "@loom/ui/lib/theme";
import { toast } from "@loom/ui/components/sonner";
import { QueryObserver, type QueryClient } from "@tanstack/react-query";
import {
  appearance,
  defaultSettings,
  isOwnThemeId,
  readTheme,
  type Appearance,
  type OwnTheme,
  type Settings,
  type ThemeFile,
} from "@loom/contract";
import { ownThemesQuery, troubleWith, type ThemeTrouble } from "./own-themes.ts";
import { settingsQuery } from "./settings-query.ts";

/** public/first-paint.js reads it too: the Theme's own CSS is in it. */
const hintKey = "loom.look";

interface Look {
  theme: string;
  appearance: Appearance;
  /** What the Theme's file held, for one of the person's own. */
  file: ThemeFile | null;
}

/** The person's own themes made so far: the same values are the same Theme. */
const made = new Map<string, Theme>();

/** The Theme of this id. One that isn't there (any more), or never worked, is Loom's own. */
export function themeOf(id: string, file: ThemeFile | null | undefined): Theme {
  if (Object.hasOwn(shippedThemes, id)) return shippedThemes[id]!;
  if (!file) return loomTheme;
  const key = JSON.stringify(file);
  let theme = made.get(key);
  if (!theme) made.set(key, (theme = resolveTheme(file)));
  return theme;
}

/** main.tsx calls this once, before the first render. */
export function followLook(queryClient: QueryClient): void {
  let look = readHint();
  printInLight();
  let stopFollowing = applyAppearance(look.appearance);
  applyTheme(themeOf(look.theme, look.file));
  let settings: Settings | undefined;
  let own: OwnTheme[] | undefined;
  let kept = false;
  const tellTrouble = troubleTeller();

  const update = () => {
    if (!settings) return;
    const { theme, appearance: chosen } = settings;
    if (chosen !== look.appearance) {
      stopFollowing();
      stopFollowing = applyAppearance(chosen);
    }
    const its = own?.find(({ id }) => id === theme);
    if (isOwnThemeId(theme) && !own) {
      // What it holds isn't here yet: the look that shows stays till it is.
      look = { ...look, appearance: chosen };
      return;
    }
    const next: Look = { theme, appearance: chosen, file: its?.theme ?? null };
    if (!kept || JSON.stringify(next) !== JSON.stringify(look)) {
      kept = true;
      look = next;
      applyTheme(themeOf(theme, next.file));
      writeHint(look);
    }
    tellTrouble(isOwnThemeId(theme) ? troubleWith(theme, its) : null);
  };

  // Hold their queries for the page's life, so both stay live.
  new QueryObserver(queryClient, settingsQuery).subscribe(({ data }) => {
    settings = data;
    update();
  });
  new QueryObserver(queryClient, ownThemesQuery).subscribe(({ data }) => {
    own = data;
    update();
  });
}

/**
 * Says once what is wrong with the picked theme, and takes it back once it is
 * right. As Loom opens, only that another theme shows: Settings lists the rest.
 */
function troubleTeller() {
  const id = "theme-trouble";
  let said: string | null | undefined;
  return (trouble: ThemeTrouble | null) => {
    const message = trouble?.message ?? null;
    if (message === said) return;
    const opening = said === undefined;
    said = message;
    if (trouble === null) toast.dismiss(id);
    else if (!opening || trouble.showsLooms) toast.error(trouble.message, { id, duration: 10_000 });
  };
}

function readHint(): Look {
  try {
    const hint = JSON.parse(localStorage.getItem(hintKey) ?? "{}") as Partial<Look>;
    return {
      theme: String(hint.theme),
      appearance: appearance.catch(defaultSettings.appearance).parse(hint.appearance),
      file: hint.file ? readTheme(hint.file).theme : null,
    };
  } catch {
    return { ...defaultSettings, file: null };
  }
}

function writeHint(look: Look): void {
  try {
    const css = themeCss(themeOf(look.theme, look.file));
    localStorage.setItem(hintKey, JSON.stringify({ ...look, css }));
  } catch {
    // Storage is off; the next load starts from Loom's own theme and the system's side.
  }
}
