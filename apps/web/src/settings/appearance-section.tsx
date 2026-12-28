// Settings → Appearance: light, dark, or as the system has it. It is stored as
// the `theme` setting.

import type { Settings } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { Section } from "./section.tsx";
import { useSaveSettings, useSettings } from "./settings-query.ts";

const appearances: { value: Settings["theme"]; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export function AppearanceSection() {
  const settings = useSettings();
  const save = useSaveSettings();
  return (
    <Section id="appearance" title="Appearance">
      <div role="group" aria-labelledby="appearance-label" className="flex gap-1">
        {appearances.map(({ value, label }) => (
          <Button
            key={value}
            size="sm"
            variant="choice"
            aria-pressed={settings?.theme === value}
            onClick={() => save({ theme: value })}
          >
            {label}
          </Button>
        ))}
      </div>
    </Section>
  );
}
