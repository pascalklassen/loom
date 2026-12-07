import { actionById } from "./actions.ts";
import { formatChord } from "./chords.ts";
import { chordsFor, type Keybindings } from "./keyboard-router.ts";
import { detectPlatform } from "./platform.ts";

/** An action's first shortcut as this platform spells it, or null if it has none. */
export function shortcutLabel(actionId: string, overrides: Keybindings = {}): string | null {
  const platform = detectPlatform();
  const action = actionById(actionId);
  const chord = action && chordsFor(action, platform, overrides)[0];
  return chord ? formatChord(chord, platform) : null;
}
