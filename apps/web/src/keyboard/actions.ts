// Every app action with a default shortcut or a palette entry: one typed list,
// dispatched by the keyboard router and listed by the palette. The
// `keybindings` setting overrides shortcuts by `id`.

import type { ThemePreference } from "@loom/ui/lib/document-theme";
import type { createAppRouter } from "../router.ts";
import { usePaletteStore } from "../palette/palette-store.ts";
import { saveSettings } from "../settings/save-settings.ts";
import type { Chord } from "./chords.ts";
import type { Platform } from "./platform.ts";

export interface ActionContext {
  router: ReturnType<typeof createAppRouter>;
}

export interface Action {
  id: string;
  title: string;
  /** The palette's heading for it, or null to keep it out of the palette. */
  group: "View" | "Theme" | null;
  keywords?: string[];
  shortcuts: Record<Platform, Chord[]>;
  /** Hidden from the palette and ignored by the keyboard while false. */
  available?: (context: ActionContext) => boolean;
  run: (context: ActionContext) => void;
}

/** The same chords on every platform; `Mod` already adapts. */
function everywhere(...chords: Chord[]): Record<Platform, Chord[]> {
  return { mac: chords, windows: chords, linux: chords };
}

const theme =
  (preference: ThemePreference) =>
  ({ router }: ActionContext) =>
    saveSettings(router.options.context.queryClient, { theme: preference });

export const actions: readonly Action[] = [
  {
    id: "palette.toggle",
    title: "Search places and actions",
    group: null,
    shortcuts: everywhere("Mod+K"),
    run: () => usePaletteStore.getState().toggle(),
  },
  {
    id: "go.settings",
    title: "Go to Settings",
    // Listed as a place; this entry gives the place its shortcut.
    group: null,
    shortcuts: everywhere("Mod+Comma"),
    run: ({ router }) => void router.navigate({ to: "/settings" }),
  },
  {
    id: "view.closeBeside",
    title: "Close the beside pane",
    group: "View",
    keywords: ["panel", "split"],
    shortcuts: everywhere(),
    available: ({ router }) => router.state.location.search.beside !== undefined,
    run: ({ router }) =>
      void router.navigate({ to: ".", search: (prev) => ({ ...prev, beside: undefined }) }),
  },
  {
    id: "theme.dark",
    title: "Use the soft dark theme",
    group: "Theme",
    keywords: ["appearance", "colour", "color", "night"],
    shortcuts: everywhere(),
    run: theme("dark"),
  },
  {
    id: "theme.light",
    title: "Use the light theme",
    group: "Theme",
    keywords: ["appearance", "colour", "color", "day"],
    shortcuts: everywhere(),
    run: theme("light"),
  },
  {
    id: "theme.system",
    title: "Follow the system theme",
    group: "Theme",
    keywords: ["appearance", "colour", "color", "auto"],
    shortcuts: everywhere(),
    run: theme("system"),
  },
];

export function actionById(id: string): Action | undefined {
  return actions.find((action) => action.id === id);
}
