// Settings → Appearance: light, dark, or as the system has it.

import type { Appearance } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { Section } from "./section.tsx";
import { useSaveSettings, useSettings } from "./settings-query.ts";

const appearances: { value: Appearance; label: string }[] = [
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
            aria-pressed={settings?.appearance === value}
            onClick={() => save({ appearance: value })}
          >
            {label}
          </Button>
        ))}
      </div>
    </Section>
  );
}
