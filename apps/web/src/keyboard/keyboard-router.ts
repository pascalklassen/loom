// The one app-level keyboard listener. main.tsx installs it before React
// renders, in the capture phase, so it sees a chord before any component does.

import { type Action, type ActionContext, actions } from "./actions.ts";
import { type Chord, chordFromEvent, firesInTextField, isTextField } from "./chords.ts";
import type { Platform } from "./platform.ts";

/** Chord to action for one platform. Two actions on one chord is a bug (tested). */
export function shortcutTable(platform: Platform): Map<Chord, Action> {
  const table = new Map<Chord, Action>();
  for (const action of actions) {
    for (const chord of action.shortcuts[platform]) table.set(chord, action);
  }
  return table;
}

export function installKeyboardRouter(context: ActionContext, platform: Platform): () => void {
  const table = shortcutTable(platform);
  const onKeyDown = (event: KeyboardEvent) => {
    // An IME is composing: the keys belong to it.
    if (event.isComposing || event.defaultPrevented) return;
    const chord = chordFromEvent(event, platform);
    const action = chord === null ? undefined : table.get(chord);
    if (!chord || !action) return;
    if (isTextField(event.target) && !firesInTextField(chord)) return;
    if (action.available && !action.available(context)) return;
    event.preventDefault();
    event.stopPropagation();
    action.run(context);
  };
  window.addEventListener("keydown", onKeyDown, { capture: true });
  return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
}
