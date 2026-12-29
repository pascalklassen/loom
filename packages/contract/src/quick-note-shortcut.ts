// The shortcut that opens the Quick note box from any program. The desktop app keeps it
// (apps/desktop/src/main/quick-note-shortcut.ts): it belongs to one computer, and the
// system hands it out, so it is no setting on the server.

import { z } from "zod";
import { chord } from "./settings.ts";

/**
 * Whether the system can be asked for this chord. It is taken from every other program,
 * so it needs two modifiers: Ctrl+C is theirs. And only a letter, a digit or a function
 * key, which the system finds on each keyboard by its name.
 */
export function worksEverywhere(shortcut: string): boolean {
  const modifiers = shortcut.split("+");
  const key = modifiers.pop()!;
  return (
    /^(?:[A-Z]|\d|F(?:[1-9]|1\d|2[0-4]))$/.test(key) &&
    modifiers.length >= 2 &&
    new Set(modifiers).size === modifiers.length &&
    modifiers.every((modifier) => ["Mod", "Ctrl", "Alt", "Shift"].includes(modifier))
  );
}

/** What it is until the person picks another: Ctrl+Alt+N, on a Mac with its Control key. */
export const firstQuickNoteShortcut = { mac: "Ctrl+Alt+N", elsewhere: "Mod+Alt+N" } as const;

export const quickNoteShortcut = z.object({
  /** As Settings writes chords: `Mod+Alt+N`. */
  chord: chord.refine(worksEverywhere),
  /**
   * `on` opens the box. `taken`: the system refused it, since another program has it.
   * `unsure`: the system's desktop hands it out and doesn't say whether it did.
   */
  state: z.enum(["on", "taken", "unsure"]),
});
export type QuickNoteShortcut = z.infer<typeof quickNoteShortcut>;
