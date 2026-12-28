// Settings → Keyboard: every action with its shortcut. The person can record a
// new one or go back to the default. Saved as the `keybindings` setting, so the
// change reaches every client.

import { Button } from "@loom/ui/components/button";
import { Kbd } from "@loom/ui/components/kbd";
import { useState, type KeyboardEvent } from "react";
import { actions } from "../keyboard/actions.ts";
import { chordFromEvent, formatChord } from "../keyboard/chords.ts";
import {
  chordRecorderAttribute,
  chordsFor,
  shortcutTable,
  type Keybindings,
} from "../keyboard/keyboard-router.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { Section } from "./section.tsx";
import { useSaveSettings, useSettings } from "./settings-query.ts";

const platform = detectPlatform();

export function KeyboardSection() {
  const settings = useSettings();
  const save = useSaveSettings();
  if (!settings) return null;
  return (
    <Section id="keyboard" title="Keyboard">
      <KeybindingsEditor
        overrides={settings.keybindings}
        onChange={(keybindings) => save({ keybindings })}
      />
    </Section>
  );
}

function KeybindingsEditor({
  overrides,
  onChange,
}: {
  overrides: Keybindings;
  onChange: (next: Keybindings) => void;
}) {
  const [recording, setRecording] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ actionId: string; text: string } | null>(null);

  const record = (actionId: string, event: KeyboardEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const plain = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
    if (event.key === "Escape" && plain) return setRecording(null);
    // Tab keeps moving focus, so it can't be a shortcut.
    if (event.key === "Tab") return;
    const chord = chordFromEvent(event.nativeEvent, platform);
    if (!chord) return;
    setRecording(null);
    const holder = shortcutTable(platform, overrides).get(chord);
    if (holder && holder.id !== actionId) {
      setProblem({
        actionId,
        text: `${formatChord(chord, platform)} is already the shortcut for "${holder.title}".`,
      });
      return;
    }
    setProblem(null);
    onChange({ ...overrides, [actionId]: [chord] });
  };

  const reset = (actionId: string) => {
    const { [actionId]: _removed, ...rest } = overrides;
    setProblem(null);
    onChange(rest);
  };

  return (
    <ul aria-label="Keyboard shortcuts" className="flex flex-col divide-y rounded-xl shadow-card">
      {actions.map((action) => {
        const chords = chordsFor(action, platform, overrides);
        const isRecording = recording === action.id;
        return (
          <li key={action.id} className="flex flex-col gap-1 px-4 py-2 touch:py-0.5">
            <div className="flex items-center gap-3">
              <span className="flex-1 text-row">{action.title}</span>
              <span className="flex gap-1" data-testid={`shortcut-${action.id}`}>
                {chords.length > 0 ? (
                  chords.map((chord) => <Kbd key={chord}>{formatChord(chord, platform)}</Kbd>)
                ) : (
                  <span className="text-2xs text-muted-foreground">None</span>
                )}
              </span>
              {isRecording ? (
                <Button
                  variant="outline"
                  size="sm"
                  autoFocus
                  {...{ [chordRecorderAttribute]: "" }}
                  onKeyDown={(event) => record(action.id, event)}
                  onBlur={() => setRecording(null)}
                  onClick={() => setRecording(null)}
                >
                  Press a shortcut…
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Change the shortcut for ${action.title}`}
                  onClick={() => setRecording(action.id)}
                >
                  Change
                </Button>
              )}
              {action.id in overrides && (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Reset the shortcut for ${action.title}`}
                  onClick={() => reset(action.id)}
                >
                  Reset
                </Button>
              )}
            </div>
            {problem?.actionId === action.id && (
              <p role="alert" className="text-2xs text-destructive">
                {problem.text}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
