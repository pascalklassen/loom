import { describe, expect, test } from "vitest";
import {
  ariaShortcut,
  chordFromEvent,
  firesInTextField,
  formatChord,
  type KeyInput,
} from "./chords.ts";

const press = (input: Partial<KeyInput>): KeyInput => ({
  key: "",
  code: "",
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...input,
});

describe("chordFromEvent", () => {
  test("Mod is Ctrl on Windows and Linux, Cmd on macOS", () => {
    expect(chordFromEvent(press({ key: "k", code: "KeyK", ctrlKey: true }), "windows")).toBe(
      "Mod+K",
    );
    expect(chordFromEvent(press({ key: "k", code: "KeyK", ctrlKey: true }), "linux")).toBe("Mod+K");
    expect(chordFromEvent(press({ key: "k", code: "KeyK", metaKey: true }), "mac")).toBe("Mod+K");
    expect(chordFromEvent(press({ key: "k", code: "KeyK", ctrlKey: true }), "mac")).toBe("Ctrl+K");
  });

  test("letters follow the layout, punctuation follows the position", () => {
    // QWERTZ: the key labelled Z sits where QWERTY has Y.
    expect(chordFromEvent(press({ key: "z", code: "KeyY", ctrlKey: true }), "windows")).toBe(
      "Mod+Z",
    );
    expect(
      chordFromEvent(press({ key: ";", code: "Comma", ctrlKey: true, shiftKey: true }), "windows"),
    ).toBe("Mod+Shift+Comma");
    // Alt on macOS types a symbol; the chord still names the key.
    expect(chordFromEvent(press({ key: "˚", code: "KeyK", altKey: true }), "mac")).toBe("Alt+K");
  });

  test("a lone modifier is no chord", () => {
    expect(
      chordFromEvent(press({ key: "Control", code: "ControlLeft", ctrlKey: true }), "windows"),
    ).toBe(null);
  });
});

describe("formatChord", () => {
  test("Windows and Linux spell modifiers with Ctrl+", () => {
    expect(formatChord("Mod+K", "windows")).toBe("Ctrl+K");
    expect(formatChord("Mod+Shift+Comma", "linux")).toBe("Ctrl+Shift+,");
  });

  test("macOS uses symbols", () => {
    expect(formatChord("Mod+K", "mac")).toBe("⌘K");
    expect(formatChord("Mod+Shift+ArrowUp", "mac")).toBe("⌘⇧↑");
  });
});

test("only chords with Mod, Ctrl or Alt fire inside a text field", () => {
  expect(firesInTextField("Mod+K")).toBe(true);
  expect(firesInTextField("Alt+ArrowUp")).toBe(true);
  expect(firesInTextField("Shift+K")).toBe(false);
  expect(firesInTextField("Escape")).toBe(false);
});

test("a chord as aria-keyshortcuts names it: Mod is Meta on a Mac, Control elsewhere", () => {
  expect(ariaShortcut("Mod+Enter", "mac")).toBe("Meta+Enter");
  expect(ariaShortcut("Mod+Enter", "windows")).toBe("Control+Enter");
  expect(ariaShortcut("Ctrl+Shift+P", "linux")).toBe("Control+Shift+P");
});
