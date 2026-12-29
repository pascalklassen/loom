// The app-level keyboard listener. main.tsx installs it before React renders,
// in the capture phase, so it sees a chord before any component does; an
// action marked `bubble` (Esc leaving focus) is heard last instead, so a
// dialog, a menu or an editor widget keeps its own use of the key.

import { type Action, type ActionContext, actions } from "./actions.ts";
import {
  type Chord,
  chordFromEvent,
  firesInTextField,
  isTextField,
  keepsChordsAttribute,
  writesWithOption,
} from "./chords.ts";
import type { Platform } from "./platform.ts";

/** Action id → chords that replace its defaults (the `keybindings` setting). */
export type Keybindings = Readonly<Record<string, Chord[]>>;

/** The chords an action answers to: the person's override, else its defaults. */
export function chordsFor(
  action: Action,
  platform: Platform,
  overrides: Keybindings,
): readonly Chord[] {
  return overrides[action.id] ?? action.shortcuts[platform];
}

/**
 * Chord to action for one platform. Two defaults on one chord is a bug
 * (tested); an override takes its chord from whichever action had it.
 */
export function shortcutTable(platform: Platform, overrides: Keybindings = {}): Map<Chord, Action> {
  const table = new Map<Chord, Action>();
  for (const action of actions) {
    if (overrides[action.id]) continue;
    for (const chord of action.shortcuts[platform]) table.set(chord, action);
  }
  for (const action of actions) {
    for (const chord of overrides[action.id] ?? []) table.set(chord, action);
  }
  return table;
}

/** Marks an element that records a chord; the router leaves its keys alone. */
export const chordRecorderAttribute = "data-chord-recorder";

function keptByPage(target: EventTarget | null, chord: Chord): boolean {
  const keeper = target instanceof Element && target.closest(`[${keepsChordsAttribute}]`);
  return !!keeper && keeper.getAttribute(keepsChordsAttribute)!.split(" ").includes(chord);
}

export function installKeyboardRouter(
  context: ActionContext,
  platform: Platform,
  overrides: () => Keybindings = () => ({}),
): () => void {
  let built: { from: Keybindings; table: Map<Chord, Action> } | null = null;
  const table = () => {
    const current = overrides();
    if (built?.from !== current) built = { from: current, table: shortcutTable(platform, current) };
    return built.table;
  };

  const listen = (phase: "capture" | "bubble") => (event: KeyboardEvent) => {
    // An IME is composing: the keys belong to it.
    if (event.isComposing || event.defaultPrevented) return;
    if (event.target instanceof Element && event.target.closest(`[${chordRecorderAttribute}]`)) {
      return;
    }
    const chord = chordFromEvent(event, platform);
    const action = chord === null ? undefined : table().get(chord);
    if (!chord || !action || (action.phase ?? "capture") !== phase) return;
    if (keptByPage(event.target, chord)) return;
    // Plain keys are typing; a text field that had a use for one took it before `bubble`.
    if (phase === "capture" && isTextField(event.target) && !firesInTextField(chord)) return;
    if (isTextField(event.target) && writesWithOption(event, platform)) return;
    if (action.available && !action.available(context)) return;
    event.preventDefault();
    event.stopPropagation();
    action.run(context);
  };
  // Most actions go first; a `bubble` one only hears a key nothing on the page took.
  const early = listen("capture");
  const late = listen("bubble");
  window.addEventListener("keydown", early, { capture: true });
  window.addEventListener("keydown", late);
  return () => {
    window.removeEventListener("keydown", early, { capture: true });
    window.removeEventListener("keydown", late);
  };
}
