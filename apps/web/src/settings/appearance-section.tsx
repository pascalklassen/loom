// Settings → Appearance: light, dark, or as the system has it.

import type { Appearance } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Section } from "./section.tsx";
import { useSaveSettings, useSettings } from "./settings-query.ts";

const appearances = ["system", "light", "dark"] as const satisfies readonly Appearance[];

export function AppearanceSection() {
  const settings = useSettings();
  const save = useSaveSettings();
  return (
    <Section id="appearance" title={t("settings.appearance.title")}>
      <div role="group" aria-labelledby="appearance-label" className="flex gap-1">
        {appearances.map((value) => (
          <Button
            key={value}
            size="sm"
            variant="choice"
            aria-pressed={settings?.appearance === value}
            onClick={() => save({ appearance: value })}
          >
            {t(`settings.appearance.${value}`)}
          </Button>
        ))}
      </div>
    </Section>
  );
}
