// The theme preference until settings are stored on the server (plan step
// 3.6). Lives for the page; a reload follows the system again.

import { applyDocumentTheme, type ThemePreference } from "@loom/ui/lib/document-theme";
import { create } from "zustand";

interface ThemePreferenceState {
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
}

export const useThemePreference = create<ThemePreferenceState>()((set) => ({
  preference: "system",
  setPreference: (preference) => set({ preference }),
}));

/** Applies the preference to <html> now and whenever it changes. main.tsx calls this once. */
export function followThemePreference(): void {
  let stopFollowing = applyDocumentTheme(useThemePreference.getState().preference);
  useThemePreference.subscribe((state, previous) => {
    if (state.preference === previous.preference) return;
    stopFollowing();
    stopFollowing = applyDocumentTheme(state.preference);
  });
}
