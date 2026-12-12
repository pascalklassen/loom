// Every app action with a default shortcut or a palette entry: one typed list,
// dispatched by the keyboard router and listed by the palette. The
// `keybindings` setting overrides shortcuts by `id`.

import type { ThemePreference } from "@loom/ui/lib/document-theme";
import { activeFile, saveDraft } from "../files/save-file.ts";
import type { createAppRouter } from "../router.ts";
import { usePaletteStore } from "../palette/palette-store.ts";
import { saveSettings } from "../settings/save-settings.ts";
import { openAgent, openPanel } from "../workbench/dock.ts";
import { useDockApi } from "../workbench/dock-api.ts";
import { toggleFocus } from "../workbench/docking.ts";
import { openTab } from "../workbench/open-tab.ts";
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
    run: ({ router }) => openTab(router, "settings"),
  },
  {
    id: "file.save",
    title: "Save the file",
    group: null,
    // Relay's chord (docs/decisions/ui-and-editor.md, Keyboard).
    shortcuts: everywhere("Mod+S"),
    // Where the active tab is a Workspace's file; a main checkout's files are read-only.
    available: ({ router }) => activeFile(router) !== null,
    run: ({ router }) => {
      const file = activeFile(router);
      if (file) {
        void saveDraft(router.options.context.queryClient, file.workspaceId, file.path);
      }
    },
  },
  {
    id: "view.agent",
    title: "Show the Agent panel",
    group: "View",
    keywords: ["agent", "claude", "thread", "chat", "transcript"],
    // Relay's chord (docs/decisions/ui-and-editor.md, Keyboard).
    shortcuts: everywhere("Alt+A"),
    // Only the wide workbench docks panels; a phone shows the Agent panel by place.
    available: () => useDockApi.getState().api !== null,
    run: () => {
      const api = useDockApi.getState().api;
      if (api) openAgent(api);
    },
  },
  {
    id: "view.changes",
    title: "Show the Changes panel",
    group: "View",
    keywords: ["git", "staged", "unstaged", "diff", "commit", "status"],
    // Relay's chord (docs/decisions/ui-and-editor.md, Keyboard).
    shortcuts: everywhere("Alt+G"),
    available: () => useDockApi.getState().api !== null,
    run: () => {
      const api = useDockApi.getState().api;
      if (api) openPanel(api, { kind: "changes" });
    },
  },
  {
    id: "view.focusGroup",
    title: "Focus the group, or leave focus",
    group: "View",
    keywords: ["maximize", "zoom", "focus mode", "restore panels"],
    // Relay's chord (docs/decisions/ui-and-editor.md, Keyboard); Esc leaves focus too.
    shortcuts: everywhere("Alt+F"),
    available: () => useDockApi.getState().api !== null,
    run: () => {
      const api = useDockApi.getState().api;
      if (api) toggleFocus(api, api.activeGroup);
    },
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
