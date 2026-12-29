// The shortcut that opens the Quick note box from any program. It is about this
// computer, so it is kept in a file of the shell's own in the profile, not in the
// settings on the server. Electron's part is handed in, so all of it is testable.

import { readFileSync } from "node:fs";
import type { GlobalShortcut } from "electron";
import { firstQuickNoteShortcut, worksEverywhere, type QuickNoteShortcut } from "@loom/contract";
import { writeFileAtomic } from "./atomic-file.ts";

/** What Electron calls a chord. */
export function acceleratorOf(chord: string): string {
  return chord
    .split("+")
    .map((part) => ({ Mod: "CommandOrControl", Ctrl: "Control" })[part] ?? part)
    .join("+");
}

/**
 * Whether the desktop hands shortcuts out, as every Wayland one does: Electron asks its
 * portal and says that it worked, whatever the answer is. Without that portal nothing
 * comes of it. https://electronjs.org/docs/latest/api/global-shortcut#usage-on-linux
 */
export function desktopHandsOutShortcuts(
  platform: NodeJS.Platform,
  env: Readonly<Record<string, string | undefined>>,
): boolean {
  return platform === "linux" && (env.XDG_SESSION_TYPE === "wayland" || !!env.WAYLAND_DISPLAY);
}

export interface KeptShortcut {
  /** What it is, and whether it works now. One that was taken is asked for again. */
  read(): QuickNoteShortcut;
  /** Puts another in its place, also one that turns out to be taken. */
  set(chord: string): QuickNoteShortcut;
}

/** Asks the system for the shortcut, and keeps it for as long as Loom runs. */
export function keepQuickNoteShortcut(
  system: Pick<GlobalShortcut, "register" | "unregister" | "isRegistered">,
  {
    file,
    onPress,
    platform,
    env,
  }: {
    file: string;
    onPress: () => void;
    platform: NodeJS.Platform;
    env: Readonly<Record<string, string | undefined>>;
  },
): KeptShortcut {
  let chord: string =
    readKept(file) ?? firstQuickNoteShortcut[platform === "darwin" ? "mac" : "elsewhere"];
  const read = (): QuickNoteShortcut => {
    const accelerator = acceleratorOf(chord);
    const isOurs = system.isRegistered(accelerator) || system.register(accelerator, onPress);
    if (!isOurs) return { chord, state: "taken" };
    return { chord, state: desktopHandsOutShortcuts(platform, env) ? "unsure" : "on" };
  };
  read();
  return {
    read,
    set(next) {
      if (!worksEverywhere(next)) throw new Error("Not a shortcut for every program");
      writeFileAtomic(file, next);
      const before = acceleratorOf(chord);
      if (system.isRegistered(before)) system.unregister(before);
      chord = next;
      return read();
    },
  };
}

/** The same, which makes the window ready (`prepare`) whenever it finds that the shortcut works. */
export function withWindowReady(shortcut: KeptShortcut, prepare: () => void): KeptShortcut {
  const ready = (now: QuickNoteShortcut): QuickNoteShortcut => {
    if (now.state !== "taken") prepare();
    return now;
  };
  return { read: () => ready(shortcut.read()), set: (chord) => ready(shortcut.set(chord)) };
}

function readKept(file: string): string | null {
  try {
    const chord = readFileSync(file, "utf8").trim();
    return worksEverywhere(chord) ? chord : null;
  } catch {
    // None was picked yet.
    return null;
  }
}
