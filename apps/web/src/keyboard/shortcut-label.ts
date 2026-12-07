import { actionById } from "./actions.ts";
import { formatChord } from "./chords.ts";
import { detectPlatform } from "./platform.ts";

/** An action's first shortcut as this platform spells it, or null if unbound here. */
export function shortcutLabel(actionId: string): string | null {
  const platform = detectPlatform();
  const chord = actionById(actionId)?.shortcuts[platform][0];
  return chord ? formatChord(chord, platform) : null;
}
