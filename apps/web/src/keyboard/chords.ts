// A chord is written `Mod+Shift+K`: modifiers in the order Mod, Ctrl, Alt,
// Shift, then one key. `Mod` is Cmd on macOS and Ctrl elsewhere; `Ctrl` is
// only for the macOS Control key.

import type { Platform } from "./platform.ts";

export type Chord = string;

/** The parts of a KeyboardEvent a chord is read from. */
export type KeyInput = Pick<
  KeyboardEvent,
  "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
>;

// Keys named by position, so Shift (which changes `event.key`) and keyboard
// layouts don't change the name.
const keysByCode: Record<string, string> = {
  Comma: "Comma",
  Period: "Period",
  Slash: "Slash",
  Backslash: "Backslash",
  BracketLeft: "BracketLeft",
  BracketRight: "BracketRight",
  Semicolon: "Semicolon",
  Quote: "Quote",
  Backquote: "Backquote",
  Minus: "Minus",
  Equal: "Equal",
};

/** The chord an event types, or null for a lone modifier. */
export function chordFromEvent(event: KeyInput, platform: Platform): Chord | null {
  const key = keyName(event);
  if (key === null) return null;
  const mod = platform === "mac" ? event.metaKey : event.ctrlKey;
  const parts = [
    mod && "Mod",
    platform === "mac" && event.ctrlKey && "Ctrl",
    event.altKey && "Alt",
    event.shiftKey && "Shift",
    key,
  ];
  return parts.filter(Boolean).join("+");
}

function keyName(event: KeyInput): string | null {
  if (["Control", "Meta", "Alt", "Shift", "AltGraph", "CapsLock"].includes(event.key)) return null;
  // Letters by the character typed, so QWERTZ's Z is Z; Alt on macOS turns
  // letters into symbols, so fall back to the key's position.
  if (/^[a-z]$/i.test(event.key)) return event.key.toUpperCase();
  if (/^Key[A-Z]$/.test(event.code)) return event.code.slice(3);
  if (/^Digit\d$/.test(event.code)) return event.code.slice(5);
  return keysByCode[event.code] ?? (event.key === " " ? "Space" : event.key);
}

const macSymbols: Record<string, string> = { Mod: "⌘", Ctrl: "⌃", Alt: "⌥", Shift: "⇧" };

const keyLabels: Record<string, string> = {
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  BracketLeft: "[",
  BracketRight: "]",
  Semicolon: ";",
  Quote: "'",
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Escape: "Esc",
};

/** How a chord reads on a chip: `⌘⇧K` on macOS, `Ctrl+Shift+K` elsewhere. */
export function formatChord(chord: Chord, platform: Platform): string {
  const parts = chord.split("+");
  const key = parts.pop()!;
  const label = keyLabels[key] ?? key;
  if (platform === "mac") return parts.map((part) => macSymbols[part] ?? part).join("") + label;
  return [...parts.map((part) => (part === "Mod" ? "Ctrl" : part)), label].join("+");
}

/** A chord as `aria-keyshortcuts` names it, so a control can say its shortcut to a screen reader. */
export function ariaShortcut(chord: Chord, platform: Platform): string {
  const names: Record<string, string> = {
    Mod: platform === "mac" ? "Meta" : "Control",
    Ctrl: "Control",
  };
  return chord
    .split("+")
    .map((part) => names[part] ?? part)
    .join("+");
}

/** A chord as the editor of a Page's text writes it. */
export const editorKeys = (chord: Chord): string =>
  chord.replaceAll("+", "-").replace(/[A-Z]$/, (letter) => letter.toLowerCase());

/**
 * Marks an element that has a use of its own for some chords while it has the focus,
 * by their names with spaces between: no action takes them there.
 */
export const keepsChordsAttribute = "data-keeps-chords";

/** Whether typing in `target` would put text somewhere. */
export function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  // The code editor takes its text through an EditContext, which TypeScript doesn't know yet.
  if ((target as { editContext?: unknown }).editContext) return true;
  if (target instanceof HTMLTextAreaElement) return true;
  if (!(target instanceof HTMLInputElement)) return false;
  return !["button", "checkbox", "radio", "range", "submit", "reset", "color", "file"].includes(
    target.type,
  );
}

/** A chord with no Mod, Ctrl or Alt is plain typing inside a text field. */
export function firesInTextField(chord: Chord): boolean {
  return /(^|\+)(Mod|Ctrl|Alt)\+/.test(chord);
}

/**
 * Whether a key writes a character by Option alone, as Option+E does on a Mac: such
 * a chord is typing inside a text field. "Dead" is an accent that waits for its letter.
 */
export function writesWithOption(event: KeyInput, platform: Platform): boolean {
  if (platform !== "mac" || !event.altKey || event.metaKey || event.ctrlKey) return false;
  return event.key.length === 1 || event.key === "Dead";
}
