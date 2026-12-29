import { expect, test } from "vitest";
import { worksEverywhere } from "./quick-note-shortcut.ts";

test.each(["Mod+Alt+N", "Ctrl+Alt+N", "Alt+Shift+7", "Mod+Shift+F9", "Mod+Alt+Shift+Q"])(
  "%s can open the box from any program",
  (chord) => {
    expect(worksEverywhere(chord)).toBe(true);
  },
);

// With less it would take a key that every program has a use for, as Ctrl+C is.
test.each(["N", "Shift+N", "Mod+C", "Alt+F4", "F9", "", "Mod+Alt", "Mod+Mod+N", "Hyper+Alt+N"])(
  "“%s” can't",
  (chord) => {
    expect(worksEverywhere(chord)).toBe(false);
  },
);

// Their place differs between keyboards, and the system counts by an American one.
test.each(["Mod+Alt+Semicolon", "Mod+Alt+ArrowUp", "Mod+Alt+Escape", "Mod+Alt+ä", "Mod+Alt+F25"])(
  "%s can't, for its key",
  (chord) => {
    expect(worksEverywhere(chord)).toBe(false);
  },
);
