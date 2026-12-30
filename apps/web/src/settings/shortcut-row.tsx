// A row of Settings → Keyboard: what a shortcut does, its keys, and Change, which waits
// for new ones.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Kbd } from "@loom/ui/components/kbd";
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { chordFromEvent, formatChord, type Chord } from "../keyboard/chords.ts";
import {
  chordRecorderAttribute,
  shortcutTable,
  type Keybindings,
} from "../keyboard/keyboard-router.ts";
import { detectPlatform } from "../keyboard/platform.ts";

const platform = detectPlatform();

/** Says which other action of Loom's has this chord, or null when none does. */
export function whoseChord(chord: Chord, keybindings: Keybindings, except?: string): string | null {
  const holder = shortcutTable(platform, keybindings).get(chord);
  if (!holder || holder.id === except) return null;
  return t("settings.keyboard.isTaken", {
    shortcut: formatChord(chord, platform),
    action: holder.title(),
  });
}

export function ShortcutRow({
  id,
  title,
  chords,
  note,
  onRecord,
  onReset,
}: {
  id: string;
  title: string;
  chords: readonly Chord[];
  /** A line under it. */
  note?: ReactNode;
  /** Takes what was pressed, or answers why it can't. */
  onRecord: (chord: Chord) => string | null;
  /** Goes back to the default; false where that is what it has. */
  onReset: (() => void) | false;
}) {
  const [recording, setRecording] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const record = (event: KeyboardEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const plain = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
    if (event.key === "Escape" && plain) return setRecording(false);
    // Tab keeps moving focus, so it can't be a shortcut.
    if (event.key === "Tab") return;
    const chord = chordFromEvent(event.nativeEvent, platform);
    if (!chord) return;
    setRecording(false);
    setProblem(onRecord(chord));
  };

  return (
    <li className="flex flex-col gap-1 px-4 py-2 touch:py-0.5">
      <div className="flex items-center gap-3">
        <span className="flex-1 text-row">{title}</span>
        <span className="flex gap-1" data-testid={`shortcut-${id}`}>
          {chords.length > 0 ? (
            chords.map((chord) => <Kbd key={chord}>{formatChord(chord, platform)}</Kbd>)
          ) : (
            <span className="text-2xs text-muted-foreground">{t("settings.keyboard.none")}</span>
          )}
        </span>
        {recording ? (
          <Button
            variant="outline"
            size="sm"
            autoFocus
            {...{ [chordRecorderAttribute]: "" }}
            onKeyDown={record}
            onBlur={() => setRecording(false)}
            onClick={() => setRecording(false)}
          >
            {t("settings.keyboard.press")}
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            aria-label={t("settings.keyboard.changeFor", { action: title })}
            onClick={() => setRecording(true)}
          >
            {t("settings.keyboard.change")}
          </Button>
        )}
        {onReset && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={t("settings.keyboard.resetFor", { action: title })}
            onClick={() => {
              setProblem(null);
              onReset();
            }}
          >
            {t("settings.keyboard.reset")}
          </Button>
        )}
      </div>
      {note}
      {problem !== null && (
        <p role="alert" className="text-2xs text-destructive">
          {problem}
        </p>
      )}
    </li>
  );
}
