// Settings → Keyboard: every action with its shortcut. The person can record a
// new one or go back to the default. Saved as the `keybindings` setting, so the
// change reaches every client. In the desktop app also the shortcut that works in any
// program, which this computer keeps (quick-note-shortcut.tsx).

import { t } from "@loom/language";
import { actions } from "../keyboard/actions.ts";
import { chordsFor, type Keybindings } from "../keyboard/keyboard-router.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { host } from "../host.ts";
import { QuickNoteShortcut } from "./quick-note-shortcut.tsx";
import { Section } from "./section.tsx";
import { useSaveSettings, useSettings } from "./settings-query.ts";
import { ShortcutRow, whoseChord } from "./shortcut-row.tsx";

const platform = detectPlatform();

export function KeyboardSection() {
  const settings = useSettings();
  const save = useSaveSettings();
  if (!settings) return null;
  const { keybindings } = settings;
  return (
    <Section id="keyboard" title={t("settings.keyboard.title")}>
      <ul
        aria-label={t("settings.keyboard.shortcuts")}
        className="flex flex-col divide-y rounded-xl shadow-card"
      >
        {host.quickNoteShortcut && <QuickNoteShortcut keybindings={keybindings} />}
        <KeybindingsEditor
          overrides={keybindings}
          onChange={(changed) => save({ keybindings: changed })}
        />
      </ul>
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
  return actions.map((action) => (
    <ShortcutRow
      key={action.id}
      id={action.id}
      title={action.title()}
      chords={chordsFor(action, platform, overrides)}
      onRecord={(chord) => {
        const trouble = whoseChord(chord, overrides, action.id);
        if (trouble === null) onChange({ ...overrides, [action.id]: [chord] });
        return trouble;
      }}
      onReset={
        action.id in overrides &&
        (() => {
          const { [action.id]: _removed, ...rest } = overrides;
          onChange(rest);
        })
      }
    />
  ));
}
